// Currency support shared by the server (validation, DB) and the UI (formatting).
// Amounts are stored as whole units: yen for JPY, dollars for CAD.

export const CURRENCIES = ['JPY', 'CAD'] as const
export type Currency = (typeof CURRENCIES)[number]

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value)
}

/** Usual starting tax rate: Japan consumption tax 10%, Canada GST 5%. */
export function defaultTaxRate(currency: Currency): number {
  return currency === 'CAD' ? 5 : 10
}

/** The currency a new estimate starts with in each UI language. */
export function defaultCurrencyFor(lang: 'en' | 'ja'): Currency {
  return lang === 'ja' ? 'JPY' : 'CAD'
}

function digits(amount: number, lang: 'en' | 'ja'): string {
  return amount.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-CA')
}

/**
 * Formats a whole-unit amount.
 * en: "¥1,234" / "CA$1,234"   ja: "1,234 円" / "1,234 カナダドル"
 */
export function formatMoney(lang: 'en' | 'ja', amount: number, currency: Currency = 'JPY'): string {
  const n = digits(amount, lang)
  if (currency === 'CAD') return lang === 'ja' ? `${n} カナダドル` : `CA$${n}`
  return lang === 'ja' ? `${n} 円` : `¥${n}`
}

/** BC provincial sales tax; applies to goods and prewritten software, not to most services. */
export const BC_PST_RATE = 7

/**
 * Tax lines for a subtotal. The main rate is consumption tax (JPY) or GST (CAD);
 * pstRate is an optional second line (provincial sales tax, CAD only). Each line
 * is rounded on its own, as it is printed on the estimate.
 */
export function taxLines(subtotal: number, taxRate: number, pstRate = 0) {
  const tax_amount = Math.round((subtotal * taxRate) / 100)
  const pst_amount = Math.round((subtotal * pstRate) / 100)
  return { tax_amount, pst_amount, total_amount: subtotal + tax_amount + pst_amount }
}
