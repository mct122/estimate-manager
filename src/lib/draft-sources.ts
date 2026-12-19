// ============================================================
// Where each drafted line item came from.
// A source is a character range [start, end) in the request text the
// server drafted from (the trimmed text). Demo mode knows which keywords
// produced each row; Claude and the local model quote the phrase, which is
// then looked up in the text. A quote that is not found is dropped: the UI
// says "no exact source" rather than guessing a position.
// ============================================================

export type SourceSpan = { start: number; end: number }

/** At most this many highlighted phrases per line item. */
export const MAX_SPANS_PER_ITEM = 5
/** A source phrase longer than this is not a phrase; it is rejected. */
export const MAX_SPAN_CHARS = 300
/** Shorter quotes ("a", "の") would match almost anywhere, so they are ignored. */
const MIN_QUOTE_CHARS = 2

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

/**
 * Server-side check for spans from any drafter: whole numbers inside the
 * text, non-empty, not too long, never splitting an emoji or other
 * surrogate pair. Invalid entries are dropped; the rest are sorted,
 * overlapping ones merged, and the list is capped.
 */
export function validateSpans(text: string, spans: unknown): SourceSpan[] {
  if (!Array.isArray(spans)) return []
  const valid: SourceSpan[] = []
  for (const span of spans) {
    if (!span || typeof span !== 'object') continue
    const { start, end } = span as Record<string, unknown>
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) continue
    const s = start as number
    const e = end as number
    if (s < 0 || e > text.length || e <= s || e - s > MAX_SPAN_CHARS) continue
    if (isLowSurrogate(text.charCodeAt(s)) || isHighSurrogate(text.charCodeAt(e - 1))) continue
    valid.push({ start: s, end: e })
  }
  valid.sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: SourceSpan[] = []
  for (const span of valid) {
    const last = merged[merged.length - 1]
    if (last && span.start <= last.end) {
      if (span.end - last.start > MAX_SPAN_CHARS) continue
      last.end = Math.max(last.end, span.end)
    } else {
      merged.push({ ...span })
    }
  }
  return merged.slice(0, MAX_SPANS_PER_ITEM)
}

/**
 * Finds a quoted phrase in the text: exact match first, then
 * case-insensitive (only when lower-casing keeps every position, so the
 * range still points at the same characters). Null when not found.
 */
export function locateQuote(text: string, quote: unknown): SourceSpan | null {
  if (typeof quote !== 'string') return null
  const q = quote.trim()
  if (q.length < MIN_QUOTE_CHARS || q.length > MAX_SPAN_CHARS) return null
  let start = text.indexOf(q)
  if (start < 0) {
    const lowerText = text.toLowerCase()
    const lowerQuote = q.toLowerCase()
    if (lowerText.length === text.length && lowerQuote.length === q.length) start = lowerText.indexOf(lowerQuote)
  }
  return start < 0 ? null : { start, end: start + q.length }
}

/**
 * A quote that points back at an earlier order ("same setup as last quarter",
 * "前回と同じ") is a real source, but it only proves the client said "same as
 * before". The specs and price of that earlier order are not in the text, so
 * the row needs a check against the old order.
 */
const BACK_REFERENCE =
  /\b(same|as)\b[^.!?]{0,30}\b(last|previous|prior|before|usual)\b|\bas (usual|before)\b|\blike last (time|year|quarter|month)\b|前回|前年|昨年|去年|先月|先期|いつもの|従来(と|通り)|同様の?(構成|内容|仕様)/i

/** True when the quoted phrase refers back to an earlier order instead of stating the specs. */
export function isBackReference(quote: string): boolean {
  return BACK_REFERENCE.test(quote)
}

/** Every range a pattern matches in the text (used by the demo drafter's keyword rules). */
export function matchSpans(text: string, pattern: RegExp): SourceSpan[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'
  const spans: SourceSpan[] = []
  for (const match of text.matchAll(new RegExp(pattern.source, flags))) {
    if (match[0].length > 0 && match.index !== undefined) {
      spans.push({ start: match.index, end: match.index + match[0].length })
    }
  }
  return spans
}

/** Splits the text into plain and highlighted pieces; each piece lists the rows it supports. */
export function sourceSegments(text: string, sources: SourceSpan[][]): { text: string; start: number; items: number[] }[] {
  const cuts = new Set<number>([0, text.length])
  for (const spans of sources) for (const s of spans) if (s.end <= text.length) cuts.add(s.start).add(s.end)
  const points = [...cuts].sort((a, b) => a - b)
  const segments: { text: string; start: number; items: number[] }[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]
    const end = points[i + 1]
    if (end <= start) continue
    const items: number[] = []
    sources.forEach((spans, index) => {
      if (spans.some((s) => s.start <= start && end <= s.end)) items.push(index)
    })
    segments.push({ text: text.slice(start, end), start, items })
  }
  return segments
}

/** Longest source note kept with one saved line item (the API's limit too). */
export const MAX_SOURCE_NOTE_CHARS = 1000

/**
 * The phrases each drafted row was based on, as one note per row (one phrase
 * per line), so they can be saved with the row. Undefined for a row with no
 * located source. Notes are cut at whole phrases to stay within the limit.
 */
export function itemSourceNotes(
  text: string,
  sources: SourceSpan[][] | undefined,
  count: number,
): (string | undefined)[] {
  return Array.from({ length: count }, (_, i) => {
    const phrases: string[] = []
    let used = 0
    for (const span of sources?.[i] ?? []) {
      if (span.start < 0 || span.end > text.length || span.start >= span.end) continue
      const phrase = text.slice(span.start, span.end).replace(/\s+/g, ' ').trim()
      if (!phrase || phrases.includes(phrase)) continue
      const cost = phrase.length + (phrases.length ? 1 : 0)
      if (used + cost > MAX_SOURCE_NOTE_CHARS) break
      phrases.push(phrase)
      used += cost
    }
    return phrases.length ? phrases.join('\n') : undefined
  })
}

/** The phrases of a saved source note. */
export function sourceNotePhrases(note: string | null | undefined): string[] {
  return (note ?? '').split('\n').map((p) => p.trim()).filter(Boolean)
}
