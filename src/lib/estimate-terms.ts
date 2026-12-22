// Validity period and payment terms printed on each estimate.
// Both are stored per estimate; new estimates start from the defaults below.
import type { Currency } from './currency'

/** How long a new estimate stays valid, counted from its issue date. */
export const DEFAULT_VALID_DAYS = 30
export const MAX_VALID_DAYS = 365

export function isValidDays(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= MAX_VALID_DAYS
}

/**
 * Payment terms are stored as a code and printed in the page language
 * (i18n key `terms.<code>`), so one estimate reads correctly in EN and JA.
 */
export const PAYMENT_TERMS = ['due_on_receipt', 'net15', 'net30', 'net45', 'net60', 'month_end_next'] as const
export type PaymentTerms = (typeof PAYMENT_TERMS)[number]

export function isPaymentTerms(value: unknown): value is PaymentTerms {
  return typeof value === 'string' && (PAYMENT_TERMS as readonly string[]).includes(value)
}

/** Usual terms: "Net 30" in Canada, "end of the following month" in Japan. */
export function defaultPaymentTerms(currency: Currency): PaymentTerms {
  return currency === 'CAD' ? 'net30' : 'month_end_next'
}

/**
 * The last day the estimate is valid: the issue date (the UTC date of
 * created_at, as printed) plus `days`. Returns "YYYY-MM-DD".
 */
export function validUntil(createdAt: string, days: number): string {
  const issued = Date.parse(createdAt.slice(0, 10) + 'T00:00:00Z')
  if (!Number.isFinite(issued)) return ''
  return new Date(issued + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** A sent estimate within this many days of its last valid day gets a reminder in the list. */
export const EXPIRY_SOON_DAYS = 7

export type Expiry =
  | { kind: 'expired'; days: number; until: string }
  | { kind: 'soon'; days: number; until: string }

/**
 * Follow-up hint for a sent estimate: `expired` once `today` is past the last
 * valid day (days = days since), `soon` when 0..EXPIRY_SOON_DAYS days remain
 * (days = days left, 0 = expires today). Drafts, won and lost estimates, and
 * estimates with more time left, return null. `today` is "YYYY-MM-DD" (UTC,
 * like the printed issue date).
 */
export function expiryOf(
  estimate: { status: string; created_at: string; valid_days: number },
  today: string,
): Expiry | null {
  if (estimate.status !== 'sent' || !isValidDays(estimate.valid_days)) return null
  const until = validUntil(estimate.created_at, estimate.valid_days)
  const end = Date.parse(until + 'T00:00:00Z')
  const now = Date.parse(today.slice(0, 10) + 'T00:00:00Z')
  if (!Number.isFinite(end) || !Number.isFinite(now)) return null
  const left = Math.round((end - now) / (24 * 60 * 60 * 1000))
  if (left < 0) return { kind: 'expired', days: -left, until }
  if (left <= EXPIRY_SOON_DAYS) return { kind: 'soon', days: left, until }
  return null
}
