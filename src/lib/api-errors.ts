/**
 * Error codes for the estimates API.
 *
 * Every error response is `{ error, code }`: `error` is a plain English
 * message for developers and logs, `code` is stable. The screens never show
 * `error`; they translate `code` into the user's language (i18n key
 * `apiError.<code>`), so English mode never shows Japanese and vice versa.
 */
export const API_ERRORS = {
  bad_json: 'The request body is not valid JSON.',
  bad_body: 'The request body must be a JSON object.',
  not_found: 'Estimate not found.',
  title_required: 'title is required (1-200 characters).',
  client_name_required: 'client_name is required (1-200 characters).',
  currency_invalid: 'currency must be JPY or CAD.',
  tax_rate_invalid: 'tax_rate must be a number from 0 to 100.',
  pst_rate_invalid: 'pst_rate must be a number from 0 to 100.',
  notes_invalid: 'notes must be a string.',
  valid_days_invalid: 'valid_days must be a whole number from 1 to 365.',
  payment_terms_invalid: 'payment_terms must be due_on_receipt, net15, net30, net45, net60 or month_end_next.',
  items_required: 'At least one line item is required.',
  item_invalid: 'Each line item must be an object.',
  description_required: 'description is required (1-500 characters).',
  quantity_invalid: 'quantity must be a whole number of 1 or more.',
  unit_price_invalid: 'unit_price must be a whole number of 0 or more.',
  total_too_large: 'The amounts are too large to calculate exactly.',
  status_required: 'status is required.',
  status_invalid: 'status must be draft, sent, won or lost.',
  sort_invalid: 'sort must be created, title, client or total.',
  order_invalid: 'order must be asc or desc.',
  page_invalid: 'page must be a whole number of 1 or more.',
  per_page_invalid: 'per_page must be a whole number from 1 to 100.',
  notes_too_long: 'notes must be 2,000 characters or fewer.',
  too_many_items: 'An estimate can have at most 100 line items.',
  rate_limited: 'Too many writes from this client. Retry after the time in Retry-After.',
  internal: 'Internal Server Error',
} as const

export type ApiErrorCode = keyof typeof API_ERRORS

export const API_ERROR_CODES = Object.keys(API_ERRORS) as ApiErrorCode[]

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(API_ERRORS, value)
}

/** The JSON body of an error response. */
export function errorBody(code: ApiErrorCode): { error: string; code: ApiErrorCode } {
  return { error: API_ERRORS[code], code }
}
