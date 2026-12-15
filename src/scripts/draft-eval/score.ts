// Scores drafted estimate rows against the hand-written labels in
// eval/draft/labels.json. Pure functions only, so the rules are unit-tested
// (__tests__/scripts/draft-eval-score.test.ts). Rules: docs/draft-eval.md.

export type Unit = 'hour' | 'day' | 'month' | 'page' | 'screen' | 'unit'
export type Qty = { exact: number[] } | { min: number; max: number } | null
export type Accept = { unit: Unit; qty: Qty; price?: [number, number] }
export type Expected = { name: string; keywords: string[]; accept: Accept[] }
export type Named = { name: string; keywords: string[] }
export type Currency = 'CAD' | 'JPY'
export type EmailLabel = {
  id: string
  lang: 'en' | 'ja'
  currency: Currency
  kind: string
  expected: Expected[]
  optional: Named[]
  mustNotAppear: Named[]
}
export type Labels = {
  defaultPrices: Record<Currency, Partial<Record<Unit, [number, number]>>>
  commonOptional: Named[]
  emails: EmailLabel[]
}
export type Row = { description: string; quantity: number; unit_price: number }

// Unit words, checked in this order. Hours before days ("person-hours"),
// months before pages, pages before screens.
const COUNTER = '(?:枚|本|件|案|式|点|個|回)'
const UNIT_PATTERNS: [Unit, RegExp][] = [
  ['hour', /\bhours?\b|\bhrs?\b|時間/i],
  ['day', /person[- ]?days?|man[- ]?days?|\bdays?\b|人日|日数|^\s*日\s*$/i],
  ['month', /\bmonths?\b|\bmonthly\b|\bmo\b|ヶ月|か月|カ月|ヵ月|月数|月額|月次|毎月|\/月|^\s*月\s*$/i],
  ['page', /\bpages?\b|ページ/i],
  ['screen', /\bscreens?\b|画面/i],
  [
    'unit',
    new RegExp(
      `\\b(?:articles?|posts?|banners?|images?|entries|items?|products?|concepts?|sets?|each|pieces?|lump|fixed|one-off|once)\\b|[0-9０-９一二三四五六七八九十]\\s*${COUNTER}|^\\s*${COUNTER}\\s*$|一式`,
      'i',
    ),
  ],
]

/**
 * The unit a reader would take from a row description. The prompt asks the
 * model to name the unit, usually in brackets at the end, so the last
 * bracketed part wins; otherwise the whole text is searched.
 */
export function detectUnit(description: string): Unit | null {
  const brackets = [...description.matchAll(/[(（]([^()（）]*)[)）]/g)].map((m) => m[1])
  for (const part of [...brackets.reverse(), description]) {
    for (const [unit, pattern] of UNIT_PATTERNS) if (pattern.test(part)) return unit
  }
  return null
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One keyword alternative: ASCII parts must start at a word boundary; "a+b" needs both parts. */
export function keywordHit(text: string, keyword: string): boolean {
  return keyword.split('+').every((part) => {
    const p = part.trim()
    if (!p) return true
    const ascii = /^[\x00-\x7f]/.test(p)
    return new RegExp(`${ascii ? '(?<![A-Za-z0-9])' : ''}${escape(p)}`, 'i').test(text)
  })
}

export const hits = (text: string, keywords: string[]) => keywords.some((k) => keywordHit(text, k))

/**
 * Pairs expected items with drafted rows (each used at most once) so that as
 * many expected items as possible are found: a maximum bipartite matching
 * (augmenting paths), so a broad keyword cannot steal a row from a narrower item.
 */
export function matchRows(expected: { keywords: string[] }[], rows: Row[]): (number | null)[] {
  const edges = expected.map((e) => rows.map((r, j) => (hits(r.description, e.keywords) ? j : -1)).filter((j) => j >= 0))
  const rowOwner: (number | null)[] = rows.map(() => null)
  const tryAssign = (i: number, seen: Set<number>): boolean => {
    for (const j of edges[i]) {
      if (seen.has(j)) continue
      seen.add(j)
      const owner = rowOwner[j]
      if (owner === null || tryAssign(owner, seen)) {
        rowOwner[j] = i
        return true
      }
    }
    return false
  }
  expected.forEach((_, i) => tryAssign(i, new Set()))
  return expected.map((_, i) => {
    const j = rowOwner.indexOf(i)
    return j >= 0 ? j : null
  })
}

export const qtyFits = (q: number, spec: Qty) =>
  spec === null ? null : 'exact' in spec ? spec.exact.includes(q) : spec.min <= q && q <= spec.max

export type ItemScore = {
  expected: string
  row: Row | null
  unit: Unit | null
  unitOk: boolean | null
  /** null when the email states no quantity for this item. */
  qtyOk: boolean | null
  priceOk: boolean | null
}
export type RowKind = 'matched' | 'split' | 'optional' | 'forbidden' | 'extra'
export type EmailScore = {
  id: string
  lang: 'en' | 'ja'
  currency: Currency
  ok: boolean
  expected: number
  drafted: number
  found: number
  missed: string[]
  unitOk: number
  qtyScored: number
  qtyOk: number
  priceOk: number
  rows: { description: string; kind: RowKind }[]
  extra: number
  forbidden: number
  /** Rows not in the email's language (no label needed): Japanese in an English draft, none in a Japanese one. */
  wrongLanguage: number
  items: ItemScore[]
}

const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/
export const wrongLanguageRows = (rows: Row[], lang: 'en' | 'ja') =>
  rows.filter((r) => JAPANESE.test(r.description) !== (lang === 'ja')).length

/**
 * Scores one draft. For a found item the detected unit chooses which accepted
 * reading applies; if the unit is missing or not accepted, quantity and price
 * are judged against the first (main) reading, as a reviewer would.
 */
export function scoreEmail(label: EmailLabel, rows: Row[] | null, labels: Pick<Labels, 'defaultPrices' | 'commonOptional'>): EmailScore {
  const drafted = rows ?? []
  const assignment = matchRows(label.expected, drafted)
  const items: ItemScore[] = label.expected.map((exp, i) => {
    const j = assignment[i]
    if (j === null) return { expected: exp.name, row: null, unit: null, unitOk: null, qtyOk: null, priceOk: null }
    const row = drafted[j]
    const unit = detectUnit(row.description)
    const reading = exp.accept.find((a) => a.unit === unit)
    const used = reading ?? exp.accept[0]
    const range = used.price ?? labels.defaultPrices[label.currency][used.unit]
    if (!range) throw new Error(`${label.id}: no price range for ${exp.name} (${used.unit})`)
    return {
      expected: exp.name,
      row,
      unit,
      unitOk: Boolean(reading),
      qtyOk: qtyFits(row.quantity, used.qty),
      priceOk: range[0] <= row.unit_price && row.unit_price <= range[1],
    }
  })
  const kinds: RowKind[] = drafted.map((row, j) => {
    if (assignment.includes(j)) return 'matched'
    if (label.mustNotAppear.some((n) => hits(row.description, n.keywords))) return 'forbidden'
    if (label.expected.some((e) => hits(row.description, e.keywords))) return 'split'
    if ([...label.optional, ...labels.commonOptional].some((n) => hits(row.description, n.keywords))) return 'optional'
    return 'extra'
  })
  const found = items.filter((i) => i.row)
  const qtyScored = found.filter((i) => i.qtyOk !== null)
  return {
    id: label.id,
    lang: label.lang,
    currency: label.currency,
    ok: rows !== null,
    expected: label.expected.length,
    drafted: drafted.length,
    found: found.length,
    missed: items.filter((i) => !i.row).map((i) => i.expected),
    unitOk: found.filter((i) => i.unitOk).length,
    qtyScored: qtyScored.length,
    qtyOk: qtyScored.filter((i) => i.qtyOk).length,
    priceOk: found.filter((i) => i.priceOk).length,
    rows: drafted.map((r, j) => ({ description: r.description, kind: kinds[j] })),
    extra: kinds.filter((k) => k === 'extra').length,
    forbidden: kinds.filter((k) => k === 'forbidden').length,
    wrongLanguage: wrongLanguageRows(drafted, label.lang),
    items,
  }
}

export type Totals = {
  emails: number
  failed: number
  expected: number
  found: number
  missed: number
  drafted: number
  extra: number
  forbidden: number
  split: number
  emailsWithForbidden: number
  wrongLanguage: number
  emailsWithWrongLanguage: number
  unitOk: number
  qtyScored: number
  qtyOk: number
  priceOk: number
}

export function totals(scores: EmailScore[]): Totals {
  const sum = (f: (s: EmailScore) => number) => scores.reduce((a, s) => a + f(s), 0)
  return {
    emails: scores.length,
    failed: scores.filter((s) => !s.ok).length,
    expected: sum((s) => s.expected),
    found: sum((s) => s.found),
    missed: sum((s) => s.missed.length),
    drafted: sum((s) => s.drafted),
    extra: sum((s) => s.extra),
    forbidden: sum((s) => s.forbidden),
    split: sum((s) => s.rows.filter((r) => r.kind === 'split').length),
    emailsWithForbidden: scores.filter((s) => s.forbidden > 0).length,
    wrongLanguage: sum((s) => s.wrongLanguage),
    emailsWithWrongLanguage: scores.filter((s) => s.wrongLanguage > 0).length,
    unitOk: sum((s) => s.unitOk),
    qtyScored: sum((s) => s.qtyScored),
    qtyOk: sum((s) => s.qtyOk),
    priceOk: sum((s) => s.priceOk),
  }
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${n} / ${d} (${Math.round((n / d) * 100)}%)`)

const FIELDS: [string, (x: Totals) => string][] = [
  ['Expected items found (recall)', (x) => pct(x.found, x.expected)],
  ['Expected items missed', (x) => String(x.missed)],
  ['Unit right (of found)', (x) => pct(x.unitOk, x.found)],
  ['Quantity right (of found, quantity stated or bounded)', (x) => pct(x.qtyOk, x.qtyScored)],
  ['Unit price in range (of found)', (x) => pct(x.priceOk, x.found)],
  ['Drafted rows', (x) => String(x.drafted)],
  ['Unrequested rows (extra, not optional)', (x) => pct(x.extra, x.drafted)],
  ['Rows the email excluded (must not appear)', (x) => `${x.forbidden} (in ${x.emailsWithForbidden} emails)`],
  ["Rows not in the email's language", (x) => `${x.wrongLanguage} (in ${x.emailsWithWrongLanguage} emails)`],
  ['Failed drafts (error, no rows)', (x) => String(x.failed)],
]

const byLanguage = (scores: EmailScore[]) => [scores, scores.filter((s) => s.lang === 'en'), scores.filter((s) => s.lang === 'ja')]

/** The per-field table for the docs: all emails, then English and Japanese. */
export function markdownTable(scores: EmailScore[]): string {
  const t = byLanguage(scores).map(totals)
  const names = ['All (n = ' + scores.length + ')', 'English emails', 'Japanese emails']
  return [
    `| Field | ${names.join(' | ')} |`,
    `| --- | ${names.map(() => '---:').join(' | ')} |`,
    ...FIELDS.map(([label, f]) => `| ${label} | ${t.map(f).join(' | ')} |`),
  ].join('\n')
}

/** Two runs on the same labels side by side: before → after, for all emails and per language. */
export function markdownCompare(before: EmailScore[], after: EmailScore[]): string {
  const b = byLanguage(before).map(totals)
  const a = byLanguage(after).map(totals)
  const names = [`All (n = ${after.length})`, 'English', 'Japanese']
  return [
    `| Field | ${names.map((n) => `${n}: before → after`).join(' | ')} |`,
    `| --- | ${names.map(() => '---').join(' | ')} |`,
    ...FIELDS.map(([label, f]) => `| ${label} | ${b.map((x, i) => `${f(x)} → ${f(a[i])}`).join(' | ')} |`),
  ].join('\n')
}
