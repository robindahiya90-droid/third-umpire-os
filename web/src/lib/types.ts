export type Court = { id: string; name: string; surface?: string; format?: string; indoor?: boolean }
export type Sport = {
  id: string; name: string; slug: string; description?: string
  slot_minutes: number; min_slots: number; max_slots: number; from_price_paise?: number; courts: Court[]
}
export type Venue = {
  id: string; slug: string; name: string; tagline?: string; address?: string; phone?: string
  whatsapp_number?: string; map_url?: string; instagram_url?: string; timezone: string
}
export type PublicSettings = {
  booking_window_days: number; advance_percent: number; hold_minutes: number; payment_mode: 'simulated' | 'razorpay'
  allow_customer_cancel: boolean; cancellation_policy: { hours_before: number; refund_percent: number }[]
  currency_symbol?: string; amenities?: string[]; about?: string
}
export type Catalog = { venue: Venue; settings: PublicSettings; sports: Sport[] }

export type Slot = {
  court_id: string; court_name: string; starts_at: string; ends_at: string; price_paise: number
  status: 'available' | 'booked' | 'past'
}

export type BookingStatus = 'held' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'no_show' | 'expired'

export type BookingView = {
  id: string; ref: string; status: BookingStatus; source: string; starts_at: string; ends_at: string
  hold_expires_at?: string | null; subtotal_paise: number; discount_paise: number; total_paise: number
  amount_due_now_paise: number; paid_paise: number; refunded_paise: number; sport: string
  customer: { name: string; phone: string }
  slots: { court: string; court_id: string; starts_at: string; ends_at: string; price_paise: number }[]
  can_cancel: boolean; refund_if_cancelled_paise: number; payment_mode: 'simulated' | 'razorpay'
  venue: { name: string; address?: string; phone?: string; map_url?: string }
  token?: string
}

export type Hold = {
  booking_id: string; ref: string; token: string; status: BookingStatus
  subtotal_paise: number; discount_paise: number; total_paise: number; amount_due_now_paise: number
  hold_expires_at: string | null; payment_mode: string
}
