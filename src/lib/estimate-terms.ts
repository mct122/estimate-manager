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
