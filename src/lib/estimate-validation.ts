import type { ApiErrorCode } from './api-errors'
import { DEFAULT_LANG, isLang, type Lang } from './i18n'
import { isCurrency, taxLines, type Currency } from './currency'
import { isPaymentTerms, isValidDays, type PaymentTerms } from './estimate-terms'

/** Upper bounds so one request cannot store an unbounded amount of data. */
export const MAX_NOTES_CHARS = 2000
export const MAX_ITEMS = 100
/** The request phrases kept with one AI-drafted line item. */
export const MAX_SOURCE_CHARS = 1000

type ItemInput = {
  description: string
  quantity: number
  unit_price: number
  /** Request phrases the AI draft based this row on; null when typed by hand. */
  source: string | null
}

type EstimateBody = {
  title: string
  client_name: string
  currency: Currency
  tax_rate: number
  pst_rate: number
  notes?: string
  /** Undefined when not sent: a new estimate uses the default, an update keeps the saved value. */
  valid_days?: number
  payment_terms?: PaymentTerms
  items: ItemInput[]
}

export function validateBody(
  body: unknown,
): { data: EstimateBody } | { error: ApiErrorCode } {
  if (!body || typeof body !== 'object') {
    return { error: 'bad_body' }
  }
  const b = body as Record<string, unknown>

  if (
    !b.title ||
    typeof b.title !== 'string' ||
    b.title.trim().length < 1 ||
    b.title.length > 200
  ) {
    return { error: 'title_required' }
  }
  if (
    !b.client_name ||
    typeof b.client_name !== 'string' ||
    b.client_name.trim().length < 1 ||
    b.client_name.length > 200
  ) {
    return { error: 'client_name_required' }
  }
  if (b.currency !== undefined && !isCurrency(b.currency)) {
    return { error: 'currency_invalid' }
  }
  if (
    b.tax_rate === undefined ||
    b.tax_rate === null ||
    typeof b.tax_rate !== 'number' ||
    !Number.isFinite(b.tax_rate) ||
    b.tax_rate < 0 ||
    b.tax_rate > 100
  ) {
    return { error: 'tax_rate_invalid' }
  }
  if (
    b.pst_rate !== undefined &&
    (typeof b.pst_rate !== 'number' ||
      !Number.isFinite(b.pst_rate) ||
      b.pst_rate < 0 ||
      b.pst_rate > 100)
  ) {
    return { error: 'pst_rate_invalid' }
  }
  if (
    b.notes !== undefined &&
    b.notes !== null &&
    typeof b.notes !== 'string'
  ) {
    return { error: 'notes_invalid' }
  }
  if (typeof b.notes === 'string' && b.notes.length > MAX_NOTES_CHARS) {
    return { error: 'notes_too_long' }
  }
  if (b.valid_days !== undefined && !isValidDays(b.valid_days)) {
    return { error: 'valid_days_invalid' }
  }
  if (b.payment_terms !== undefined && !isPaymentTerms(b.payment_terms)) {
    return { error: 'payment_terms_invalid' }
  }
  if (
    !b.items ||
    !Array.isArray(b.items) ||
    (b.items as unknown[]).length < 1
  ) {
    return { error: 'items_required' }
  }
  if ((b.items as unknown[]).length > MAX_ITEMS) {
    return { error: 'too_many_items' }
  }

  for (const item of b.items as unknown[]) {
    if (!item || typeof item !== 'object')
      return { error: 'item_invalid' }
    const it = item as Record<string, unknown>
    if (
      !it.description ||
      typeof it.description !== 'string' ||
      it.description.trim().length < 1 ||
      it.description.length > 500
    ) {
      return { error: 'description_required' }
    }
    if (!Number.isSafeInteger(it.quantity) || (it.quantity as number) < 1) {
      return { error: 'quantity_invalid' }
    }
    if (!Number.isSafeInteger(it.unit_price) || (it.unit_price as number) < 0) {
      return { error: 'unit_price_invalid' }
    }
    if (
      it.source !== undefined &&
      it.source !== null &&
      (typeof it.source !== 'string' || it.source.length > MAX_SOURCE_CHARS)
    ) {
      return { error: 'item_invalid' }
    }
  }

  // JSON numbers and SQLite reads must remain within JavaScript's exact integer range.
  const amounts = (b.items as ItemInput[]).map(
    (item) => item.quantity * item.unit_price,
  )
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0)
  const total = taxLines(subtotal, b.tax_rate as number, (b.pst_rate as number | undefined) ?? 0).total_amount
  if (
    amounts.some((amount) => !Number.isSafeInteger(amount)) ||
    !Number.isSafeInteger(subtotal) ||
    !Number.isSafeInteger(total)
  ) {
    return { error: 'total_too_large' }
  }

  return {
    data: {
      title: (b.title as string).trim(),
      client_name: (b.client_name as string).trim(),
      currency: (b.currency as Currency | undefined) ?? 'JPY',
      tax_rate: b.tax_rate as number,
      pst_rate: (b.pst_rate as number | undefined) ?? 0,
      notes:
        b.notes !== undefined && b.notes !== null
          ? (b.notes as string)
          : undefined,
      valid_days: b.valid_days as number | undefined,
      payment_terms: b.payment_terms as PaymentTerms | undefined,
      items: (b.items as Record<string, unknown>[]).map((it) => ({
        description: (it.description as string).trim(),
        quantity: it.quantity as number,
        unit_price: it.unit_price as number,
        source: typeof it.source === 'string' && it.source.trim() ? it.source.trim() : null,
      })),
    },
  }
}

/** Never interpret an ID prefix as a different estimate (e.g. "1abc" as 1). */
export function parseEstimateId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/**
 * Title prefix for a copy, in the language of the UI that asked for it.
 * Only lang=ja gets the Japanese prefix; no language or an unknown one gets English.
 */
export const COPY_PREFIX: Record<Lang, string> = { en: 'Copy of ', ja: '[複製] ' }

/** Reads `lang` from a duplicate request body; anything but `ja` means English (the app's default language). */
export function copyLang(body: unknown): Lang {
  const lang = body && typeof body === 'object' ? (body as Record<string, unknown>).lang : undefined
  return isLang(lang) ? lang : DEFAULT_LANG
}

/** Keep the copy label within the existing 200 UTF-16-unit title limit. */
export function duplicateTitle(title: string, lang: Lang = DEFAULT_LANG): string {
  let result = ''
  for (const character of COPY_PREFIX[lang] + title) {
    if (result.length + character.length > 200) break
    result += character
  }
  return result
}
