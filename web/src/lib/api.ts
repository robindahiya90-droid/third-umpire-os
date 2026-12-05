import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL || window.location.origin
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'dev-anon-key'

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'tu-auth' },
})

export const FUNCTIONS_URL = `${url.replace(/\/$/, '')}/functions/v1`

const FRIENDLY: Record<string, string> = {
  SLOT_TAKEN: 'Someone just grabbed one of those slots. Please pick another time.',
  SLOT_INVALID: 'That time is not open for booking.',
  SLOT_PAST: 'That slot has already started.',
  SLOT_TOO_FAR: 'That date is too far ahead to book yet.',
  SLOT_COUNT: 'Please choose a different number of slots.',
  INVALID_PHONE: 'Please enter a valid 10-digit mobile number.',
  NAME_REQUIRED: 'Please enter your name.',
  COUPON_INVALID: 'That code is not valid.',
  COUPON_MIN_AMOUNT: 'Add more time to use this code.',
  COUPON_USED_UP: 'This code has been fully used.',
  COUPON_ALREADY_USED: 'You have already used this code.',
  CUSTOMER_BLOCKED: 'Please call the venue to book.',
  CANNOT_CANCEL: 'This booking can no longer be cancelled.',
  CANCEL_DISABLED: 'Please call the venue to cancel.',
  NOT_ALLOWED: 'Your role cannot do this.',
  NOTHING_TO_PAY: 'Nothing left to pay on this booking.',
  BOOKING_NOT_FOUND: 'We could not find that booking.',
}

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    const code = (error.message || '').trim()
    throw new ApiError(code, error.hint || FRIENDLY[code] || 'Something went wrong. Please try again.')
  }
  return data as T
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error) return e.message
  return 'Something went wrong. Please try again.'
}
