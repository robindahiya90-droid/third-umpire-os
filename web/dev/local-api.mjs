// Local stand-in for Supabase (PostgREST + GoTrue subset) so the app runs and is testable
// against a plain Postgres. NOT for production. Usage: DATABASE_URL=postgres://... node dev/local-api.mjs
import http from 'node:http'
import crypto from 'node:crypto'
import pg from 'pg'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL || 'postgres://postgres@localhost:5432/tu_dev' })
const PORT = Number(process.env.PORT || 54321)
const users = new Map() // email -> {id, password}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const mkJwt = (claims) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.dev`
const readJwt = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()) } catch { return null } }

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', ...headers })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

async function body(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const s = Buffer.concat(chunks).toString()
  return s ? JSON.parse(s) : {}
}

function session(email) {
  const h = crypto.createHash('md5').update(email.toLowerCase()).digest('hex')
  const uid = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
  const exp = Math.floor(Date.now() / 1000) + 3600
  return { access_token: mkJwt({ sub: uid, email, role: 'authenticated', exp, aud: 'authenticated' }), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'dev-' + email, user }
}

async function withRole(req, fn) {
  const auth = (req.headers.authorization || '').replace(/^Bearer /, '')
  const claims = auth && auth.split('.').length === 3 ? readJwt(auth) : null
  const role = claims?.role === 'authenticated' ? 'authenticated' : 'anon'
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${role}`)
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims || { role: 'anon' })])
    const r = await fn(c)
    await c.query('commit')
    return r
  } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
}

const ident = (s) => '"' + String(s).replace(/"/g, '""') + '"'

function filters(params, startIdx) {
  const where = [], vals = []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue
    const m = /^(eq|neq|gt|gte|lt|lte|is|in|ilike)\.(.*)$/.exec(v)
    if (!m) continue
    const [, op, raw] = m
    if (op === 'is') { where.push(`${ident(k)} is ${raw === 'null' ? 'null' : raw === 'true' ? 'true' : 'false'}`); continue }
    if (op === 'in') { const list = raw.replace(/^\(|\)$/g, '').split(','); vals.push(list); where.push(`${ident(k)}::text = any($${startIdx + vals.length})`); continue }
    const sql = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike' }[op]
    vals.push(op === 'ilike' ? raw.replace(/\*/g, '%') : raw)
    where.push(`${ident(k)}::text ${sql} $${startIdx + vals.length}::text`)
  }
  return { where: where.length ? ' where ' + where.join(' and ') : '', vals }
}

function orderBy(params) {
  const o = params.get('order')
  if (!o) return ''
  return ' order by ' + o.split(',').map((p) => { const [c, d] = p.split('.'); return ident(c) + (d === 'desc' ? ' desc' : ' asc') }).join(', ')
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, undefined, { 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' })
  const url = new URL(req.url, 'http://x')
  try {
    // ---- Auth (dev): any email/password works; sign-up and sign-in behave the same.
    if (url.pathname === '/auth/v1/signup' || (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password')) {
      const b = await body(req)
      const u = users.get(b.email?.toLowerCase())
      if (u && u.password !== b.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' })
      users.set(b.email.toLowerCase(), { password: b.password })
      return send(res, 200, session(b.email))
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const b = await body(req)
      return send(res, 200, session(String(b.refresh_token).replace(/^dev-/, '')))
    }
    if (url.pathname === '/auth/v1/user') {
      const c = readJwt((req.headers.authorization || '').replace(/^Bearer /, ''))
      return c ? send(res, 200, session(c.email).user) : send(res, 401, { msg: 'no user' })
    }
    if (url.pathname === '/auth/v1/logout') return send(res, 204)

    // ---- RPC
    const rpcM = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)
    if (rpcM) {
      const args = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await body(req)
      const keys = Object.keys(args)
      const vals = keys.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' ? (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : JSON.stringify(v)) : v })
      const sql = `select * from ${ident(rpcM[1])}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})`
      const r = await withRole(req, (c) => c.query(sql, vals))
      const scalar = r.fields.length === 1 && r.fields[0].name === rpcM[1]
      if (scalar) return send(res, 200, r.rows[0]?.[rpcM[1]] ?? null)
      return send(res, 200, r.rows)
    }

    // ---- Tables
    const tM = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)
    if (tM) {
      const t = ident(tM[1]); const p = url.searchParams
      const wantRow = (req.headers.prefer || '').includes('return=representation')
      if (req.method === 'GET') {
        const f = filters(p, 0)
        const r = await withRole(req, (c) => c.query(`select * from ${t}${f.where}${orderBy(p)}${p.get('limit') ? ' limit ' + Number(p.get('limit')) : ''}`, f.vals))
        const single = (req.headers.accept || '').includes('vnd.pgrst.object')
        return send(res, 200, single ? r.rows[0] ?? null : r.rows)
      }
      if (req.method === 'POST') {
        const b = await body(req); const rows = Array.isArray(b) ? b : [b]
        const out = await withRole(req, async (c) => {
          const res2 = []
          for (const row of rows) {
            const ks = Object.keys(row)
            const upsert = (req.headers.prefer || '').includes('resolution=merge-duplicates')
            const r = await c.query(`insert into ${t} (${ks.map(ident).join(',')}) values (${ks.map((_, i) => `$${i + 1}`).join(',')})${upsert ? ` on conflict (id) do update set ${ks.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(',')}` : ''} returning *`,
              ks.map((k) => (row[k] !== null && typeof row[k] === 'object' && !Array.isArray(row[k]) ? JSON.stringify(row[k]) : row[k])))
            res2.push(...r.rows)
          }
          return res2
        })
        return send(res, 201, wantRow ? out : undefined)
      }
      if (req.method === 'PATCH') {
        const b = await body(req); const ks = Object.keys(b)
        const f = filters(p, ks.length)
        const r = await withRole(req, (c) => c.query(`update ${t} set ${ks.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')}${f.where} returning *`,
          [...ks.map((k) => (b[k] !== null && typeof b[k] === 'object' && !Array.isArray(b[k]) ? JSON.stringify(b[k]) : b[k])), ...f.vals]))
        return send(res, 200, wantRow ? r.rows : undefined)
      }
      if (req.method === 'DELETE') {
        const f = filters(p, 0)
        await withRole(req, (c) => c.query(`delete from ${t}${f.where}`, f.vals))
        return send(res, 204)
      }
    }
    // ---- Functions (dev): not available locally
    if (url.pathname.startsWith('/functions/')) return send(res, 501, { error: 'Edge functions are not available in local dev' })
    send(res, 404, { message: 'not found' })
  } catch (e) {
    const status = e.code === '42501' ? 403 : 400
    send(res, status, { code: e.code, message: e.message, hint: e.hint || null, details: e.detail || null })
  }
})

server.listen(PORT, () => console.log(`local API on http://localhost:${PORT}`))
