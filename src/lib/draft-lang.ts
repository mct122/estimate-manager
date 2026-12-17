import type { Lang } from './i18n'
import type { EstimateDraft } from './ai-estimate'
import { withoutUnitLabel } from './units'

// Which language a draft is written in, and what to do when a model answers in the other one.

const JAPANESE_CHAR = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/
const JAPANESE_CHARS = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/g

/**
 * The language a request is written in: Japanese when Japanese characters are
 * at least a quarter of the Latin letters (an English word has several letters,
 * a Japanese word one or two characters), English otherwise. Too little text
 * to tell (under 4 letters or characters) gives null, so the UI language is used.
 */
export function detectTextLang(text: string): Lang | null {
  const japanese = text.match(JAPANESE_CHARS)?.length ?? 0
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0
  if (japanese + latin < 4) return null
  return japanese * 4 >= latin ? 'ja' : 'en'
}

/** The language a model drafts in: the request's own language, else the UI language. */
export function draftLang(text: string, uiLang: Lang): Lang {
  return detectTextLang(text) ?? uiLang
}

/**
 * True when drafted rows are not in the draft language: in English, any row
 * with Japanese characters; in Japanese, more than half of the rows with none
 * (short Latin terms such as "LP" or "CSV" inside Japanese rows are fine).
 * A trailing unit label is not counted: it is normalised separately.
 */
export function languageMismatch(draft: Pick<EstimateDraft, 'items'>, lang: Lang): boolean {
  const japaneseRows = draft.items.filter((item) => JAPANESE_CHAR.test(withoutUnitLabel(item.description))).length
  return lang === 'en' ? japaneseRows > 0 : japaneseRows * 2 < draft.items.length
}

/** Added to the system prompt for the one retry after a language mismatch. */
export function strictLanguageRule(lang: Lang): string {
  return lang === 'en'
    ? '\n- IMPORTANT: the previous answer was not in English. Write the title, every item description (including its unit, e.g. "(person-days)") and every assumption in English only. Keep only company and person names as written.'
    : '\n- IMPORTANT: the previous answer was not in Japanese. Write the title, every item description (including its unit, e.g. "（人日）") and every assumption in Japanese only. Keep only company and person names as written.'
}
