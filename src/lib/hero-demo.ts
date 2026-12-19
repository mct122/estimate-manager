// ============================================================
// Content for the list page's hero demo: one built-in sample request and the
// demo drafter's real output for it, in the UI language. Nothing here is
// written by hand, so the demo always matches what the app produces.
// ============================================================

import { demoDraft } from './demo-drafter'
import { defaultCurrencyFor, defaultTaxRate, taxLines, type Currency } from './currency'
import { sampleBySlug } from './sample-requests'
import type { Lang } from './i18n'
import type { SampleSlug } from './sample-slugs'

/** Most rows the demo shows; the rest are summed into one "more rows" line. */
export const HERO_DEMO_MAX_ROWS = 5

/** The sample each language's demo types out. */
export const HERO_DEMO_SAMPLE: Record<Lang, SampleSlug> = { en: 'english-request', ja: 'inquiry-email' }

export type HeroDemo = {
  email: string
  currency: Currency
  taxRate: number
  rows: { description: string; amount: number }[]
  /** Rows not shown, and their amount. */
  more: { count: number; amount: number }
  subtotal: number
  total: number
}

export function heroDemo(lang: Lang): HeroDemo {
  const sample = sampleBySlug(HERO_DEMO_SAMPLE[lang])
  if (!sample) throw new Error(`missing hero demo sample for ${lang}`)
  const currency = defaultCurrencyFor(lang)
  const taxRate = defaultTaxRate(currency)
  const all = demoDraft(sample.text, lang, currency).items.map((i) => ({
    description: i.description,
    amount: i.quantity * i.unit_price,
  }))
  const rows = all.slice(0, HERO_DEMO_MAX_ROWS)
  const rest = all.slice(HERO_DEMO_MAX_ROWS)
  const subtotal = all.reduce((sum, r) => sum + r.amount, 0)
  return {
    email: sample.text,
    currency,
    taxRate,
    rows,
    more: { count: rest.length, amount: rest.reduce((sum, r) => sum + r.amount, 0) },
    subtotal,
    total: taxLines(subtotal, taxRate).total_amount,
  }
}
