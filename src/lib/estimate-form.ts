// Pure logic behind the estimate form: what the inputs hold while typing, the
// one rule for a valid line item, the validation messages and the request body.
// No React here, so every rule is unit-tested without rendering the form.

import type { MessageKey } from './i18n'
import type { Currency } from './currency'
import { isValidDays, type PaymentTerms } from './estimate-terms'

/** A line item as typed: every field is the raw input text. */
export type ItemForm = {
  description: string
  quantity: string
  unit_price: string
  /** Request phrases an AI-drafted row came from (not an input; saved with the row). */
  source?: string
}

type ItemErrors = {
  description?: MessageKey
  quantity?: MessageKey
  unit_price?: MessageKey
}

// Errors hold message keys so they follow the language toggle.
export type FormErrors = {
  title?: MessageKey
  client_name?: MessageKey
  tax_rate?: MessageKey
  pst_rate?: MessageKey
  valid_days?: MessageKey
  items?: MessageKey
  itemErrors?: ItemErrors[]
}

/** Everything the form holds, as typed. */
export type FormFields = {
  title: string
  clientName: string
  currency: Currency
  taxRate: string
  pstRate: string
  notes: string
  validDays: string
  paymentTerms: PaymentTerms
  items: ItemForm[]
}

export const emptyItem = (): ItemForm => ({
  description: '',
  quantity: '1',
  unit_price: '0',
})

/** Stored or drafted numbers -> the text the inputs show. */
export function toItemForms(
  items: { description: string; quantity: number; unit_price: number; source?: string | null }[],
): ItemForm[] {
  return items.map((item) => ({
    description: item.description,
    quantity: String(item.quantity),
    unit_price: String(item.unit_price),
    ...(item.source ? { source: item.source } : {}),
  }))
}

/** Quantity is a whole number of at least 1. Blank text counts as 0, so it fails. */
function quantityOk(item: ItemForm): boolean {
  const q = Number(item.quantity)
  return Number.isSafeInteger(q) && q >= 1
}

/** Unit price is typed, whole and not negative. */
function unitPriceOk(item: ItemForm): boolean {
  const p = Number(item.unit_price)
  return !!item.unit_price.trim() && Number.isSafeInteger(p) && p >= 0
}

/** The one rule for a line the totals can count: both numbers valid and their product exact. */
export function itemNumbersValid(item: ItemForm): boolean {
  return (
    quantityOk(item) &&
    unitPriceOk(item) &&
    Number.isSafeInteger(Number(item.quantity) * Number(item.unit_price))
  )
}

/** Quantity x unit price, or 0 while the line is not valid. */
export function itemAmount(item: ItemForm): number {
  return itemNumbersValid(item) ? Number(item.quantity) * Number(item.unit_price) : 0
}

/** A typed percentage between 0 and 100. */
function rateOk(text: string): boolean {
  const rate = Number(text)
  return !!text.trim() && Number.isFinite(rate) && rate >= 0 && rate <= 100
}

/** True when the live totals can be shown: every line and every tax rate in use is valid. */
export function totalsValid(
  fields: Pick<FormFields, 'items' | 'taxRate' | 'pstRate' | 'currency'>,
): boolean {
  return (
    fields.items.every(itemNumbersValid) &&
    rateOk(fields.taxRate) &&
    (fields.currency !== 'CAD' || rateOk(fields.pstRate))
  )
}

/** Field errors for the whole form; an empty object means it can be saved. */
export function validateForm(fields: FormFields): FormErrors {
  const errs: FormErrors = {}

  if (!fields.title.trim() || fields.title.length > 200) {
    errs.title = 'form.err.title'
  }
  if (!fields.clientName.trim() || fields.clientName.length > 200) {
    errs.client_name = 'form.err.client'
  }
  if (!rateOk(fields.taxRate)) {
    errs.tax_rate = 'form.err.taxRate'
  }
  if (fields.currency === 'CAD' && !rateOk(fields.pstRate)) {
    errs.pst_rate = 'form.err.pstRate'
  }
  if (!isValidDays(Number(fields.validDays)) || !fields.validDays.trim()) {
    errs.valid_days = 'form.err.validDays'
  }
  if (fields.items.length < 1) {
    errs.items = 'form.err.items'
  }

  const itemErrors = fields.items.map((item) => {
    const e: ItemErrors = {}
    if (!item.description.trim() || item.description.length > 500) {
      e.description = 'form.err.description'
    }
    if (!quantityOk(item)) {
      e.quantity = 'form.err.quantity'
    }
    if (!unitPriceOk(item)) {
      e.unit_price = 'form.err.unitPrice'
    }
    return e
  })
  if (itemErrors.some((e) => Object.keys(e).length > 0)) errs.itemErrors = itemErrors

  return errs
}

/** The JSON body for POST /api/estimates and PUT /api/estimates/:id. */
export function toRequestBody(fields: FormFields) {
  return {
    title: fields.title.trim(),
    client_name: fields.clientName.trim(),
    currency: fields.currency,
    tax_rate: Number(fields.taxRate),
    pst_rate: fields.currency === 'CAD' ? Number(fields.pstRate) : 0,
    notes: fields.notes.trim() || undefined,
    valid_days: Number(fields.validDays),
    payment_terms: fields.paymentTerms,
    items: fields.items.map((item) => ({
      description: item.description.trim(),
      quantity: Number(item.quantity),
      unit_price: Number(item.unit_price),
      ...(item.source ? { source: item.source } : {}),
    })),
  }
}
