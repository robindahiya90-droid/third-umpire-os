import { chromium } from '../../web/node_modules/playwright-core/index.mjs'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errs = []; p.on('pageerror', (e) => errs.push(String(e)))
const base = process.env.BASE_URL || 'http://127.0.0.1:5173'
const toast = async (re) => { await p.waitForSelector(`text=${re}`, { timeout: 5000 }); console.log('ok:', re) }
await p.goto(base + '/admin', { waitUntil: 'networkidle' })
await p.fill('#em', 'owner@thirdumpire.test'); await p.fill('#pw', 'password123'); await p.click('button:has-text("Sign in")'); await p.waitForTimeout(2000)
// go to day after tomorrow (empty-ish morning)
await p.locator('button:has-text("MON")').first().click().catch(()=>{}); await p.waitForTimeout(1200)
await p.click('button:has-text("New booking")'); await p.waitForTimeout(600)
await p.selectOption('#st', { index: 12 }); await p.fill('#nn', 'Test Walkin'); await p.fill('#pp', '9876500001')
await p.click('button:has-text("Add booking")'); await toast('Booking added'); await p.waitForTimeout(1200)
await p.locator('button:has-text("Test Walkin")').first().click(); await p.waitForTimeout(600)
await p.click('button:has-text("Cancel")'); await p.waitForTimeout(300)
await p.click('button:has-text("None")'); await p.click('button:has-text("Cancel booking")'); await toast('Booking cancelled'); await p.waitForTimeout(800)
await p.click('button:has-text("Block time")'); await p.waitForTimeout(600); const sels = p.locator('.fixed select'); await sels.nth(0).selectOption({ index: 24 }); await sels.nth(1).selectOption({ index: 25 }); await p.locator('.fixed button:has-text("Block time")').last().click(); await p.waitForTimeout(1500); await toast('Time blocked'); await p.waitForTimeout(1000)
await p.goto(base + '/admin/settings/pricing', { waitUntil: 'networkidle' }); await p.waitForTimeout(800)
await p.locator('button:has-text("Add price rule")').first().click(); await p.waitForTimeout(300)
const priceInputs = p.locator('input.tabular'); 
await p.locator('label:has-text("Price (₹)") + input').nth(1).fill('700')
await p.locator('button:has-text("Save")').nth(1).click(); await toast('Peak evening saved'); 
await p.goto(base + '/admin/settings/staff', { waitUntil: 'networkidle' }); await p.waitForTimeout(800)
await p.fill('input[placeholder="Name"]', 'Desk Boy'); await p.fill('input[placeholder="Email"]', 'desk@thirdumpire.test'); await p.click('button:has-text("Add")'); await toast('Desk Boy can now sign in')
await p.goto(base + '/admin/settings/policies', { waitUntil: 'networkidle' }); await p.waitForTimeout(800)
await p.locator('label:has-text("Pay online to confirm") + div input').fill('30'); await p.waitForTimeout(300)
await p.click('button:has-text("Save changes")'); await toast('Rules updated')
console.log('errors:', errs); await b.close()
