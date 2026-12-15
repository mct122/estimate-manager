import type { Lang } from './i18n'

// ============================================================
// Unit labels in drafted rows
// A model may end a row with "(人日)", "(Person-Days)", "(hrs)" or "(pcs)".
// The trailing bracket is rewritten to the labels the app already uses
// (demo drafter and sample estimates), in the draft's language. Anything
// that is not exactly a known unit word, such as "(3案)" or "(5 pages)", is left alone.
// ============================================================

export type UnitKey = 'hour' | 'day' | 'month' | 'page' | 'item'

const SYNONYMS: [UnitKey, RegExp][] = [
  ['hour', /^(?:hours?|hrs?|h|person[- ]?hours?|man[- ]?hours?|時間|人時)$/i],
  ['day', /^(?:days?|person[- ]?days?|man[- ]?days?|人日|日|日数)$/i],
  ['month', /^(?:months?|mos?|monthly|月|ヶ月|か月|カ月|ヵ月|ケ月|月額|月数)$/i],
  ['page', /^(?:pages?|p|ページ|頁)$/i],
  ['item', /^(?:items?|pcs?|pieces?|units?|each|lump[- ]?sum|sets?|式|一式|個|点)$/i],
]

/** The unit a bracket's text names, or null when it is not exactly a unit word. */
export function unitKey(label: string): UnitKey | null {
  const text = label.trim()
  for (const [key, pattern] of SYNONYMS) if (pattern.test(text)) return key
  return null
}

/**
 * The app's label for a unit. One-off items use the existing lump-sum label
 * ("(lump sum)" / "（一式）"); several items are counted ("(items)" / "（個）").
 */
export function unitLabel(key: UnitKey, lang: Lang, quantity = 1): string {
  const labels: Record<UnitKey, [string, string]> = {
    hour: ['hours', '時間'],
    day: ['person-days', '人日'],
    month: ['months', '月'],
    page: ['pages', 'ページ'],
    item: quantity === 1 ? ['lump sum', '一式'] : ['items', '個'],
  }
  const [en, ja] = labels[key]
  return lang === 'ja' ? `（${ja}）` : `(${en})`
}

/** Rewrites a row's trailing unit bracket to the app's label in the given language. */
export function normalizeUnitLabel(description: string, lang: Lang, quantity = 1): string {
  const match = description.match(/^([\s\S]*?)\s*[(（]([^()（）]*)[)）]\s*$/)
  if (!match) return description
  const key = unitKey(match[2])
  if (!key || !match[1]) return description
  return `${match[1]}${lang === 'ja' ? '' : ' '}${unitLabel(key, lang, quantity)}`
}

/** A row without its trailing unit bracket, e.g. for checking the language of the words alone. */
export function withoutUnitLabel(description: string): string {
  const match = description.match(/^([\s\S]*?)\s*[(（]([^()（）]*)[)）]\s*$/)
  return match && match[1] && unitKey(match[2]) ? match[1] : description
}

/** Every row of a draft with its unit label normalised. */
export function normalizeUnits<T extends { items: { description: string; quantity: number }[] }>(draft: T, lang: Lang): T {
  return {
    ...draft,
    items: draft.items.map((item) => ({ ...item, description: normalizeUnitLabel(item.description, lang, item.quantity) })),
  }
}
