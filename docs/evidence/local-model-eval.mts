// Runs the five fictional emails through the app's own local-model drafter
// (lib/ai-estimate.ts, AI_PROVIDER=ollama) and scores the drafts against the
// hand-written expected line items. Free: it only talks to Ollama on this PC.
//   cd src && node --import tsx ../docs/evidence/local-model-eval.mts
// Writes docs/evidence/local-model-eval/results.json and raw-<id>.json.
// Rules for "match" and "needs editing": docs/local-model-eval.md.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DraftItem } from '../../src/lib/ai-estimate.ts'
import aiModule from '../../src/lib/ai-estimate.ts'

// src/ is CommonJS for Node, so the module arrives as one default export.
const { draftEstimate, readChatCompletion, postWithoutHeaderTimeout } = aiModule as unknown as typeof import('../../src/lib/ai-estimate.ts')

type Range = { min?: number; max?: number; exact?: number[]; pages?: number }
type Expected = { name: string; keywords: string[]; qty: Range; price: { min: number; max: number } }
type Email = {
  id: string
  kind: string
  lang: 'en' | 'ja'
  currency: 'JPY' | 'CAD'
  text: string
  expected: Expected[]
  notExpected?: { name: string; keywords: string[] }
  minAssumptions?: number
}

const here = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(here, 'local-model-eval')
const { emails } = JSON.parse(fs.readFileSync(path.join(outDir, 'emails.json'), 'utf8')) as { emails: Email[] }
const only = process.env.EVAL_ONLY?.split(',')

const env = {
  AI_PROVIDER: 'ollama',
  OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
  OLLAMA_MODEL: process.env.OLLAMA_MODEL,
}
if (/-cloud\b|:cloud\b/i.test(env.OLLAMA_MODEL ?? '')) throw new Error('Local models only')

const has = (text: string, keywords: string[]) => {
  const lower = text.toLowerCase()
  return keywords.some((k) => lower.includes(k.toLowerCase()))
}
const qtyOk = (q: number, r: Range) =>
  r.exact ? r.exact.includes(q) : q === r.pages || ((r.min ?? 1) <= q && q <= (r.max ?? Infinity))

/** Greedy keyword match in the order of the expected list; one drafted row per expected item. */
export function score(email: Email, items: DraftItem[], assumptions: string[]) {
  const used = new Set<number>()
  const rows = email.expected.map((exp) => {
    const index = items.findIndex((item, i) => !used.has(i) && has(item.description, exp.keywords))
    if (index < 0) return { expected: exp.name, matched: null, qtyOk: false, priceOk: false }
    used.add(index)
    const item = items[index]
    return {
      expected: exp.name,
      matched: item.description,
      quantity: item.quantity,
      unit_price: item.unit_price,
      qtyOk: qtyOk(item.quantity, exp.qty),
      priceOk: exp.price.min <= item.unit_price && item.unit_price <= exp.price.max,
    }
  })
  const extras = items.filter((_, i) => !used.has(i)).map((item) => item.description)
  const unwanted = email.notExpected ? items.filter((item) => has(item.description, email.notExpected!.keywords)).map((i) => i.description) : []
  const matched = rows.filter((r) => r.matched && r.qtyOk).length
  const found = rows.filter((r) => r.matched).length
  const toChange = rows.filter((r) => r.matched && (!r.qtyOk || !r.priceOk)).length
  const missing = rows.filter((r) => !r.matched).length
  return {
    expectedCount: email.expected.length,
    draftedCount: items.length,
    found,
    matched,
    pricesInRange: rows.filter((r) => r.matched && r.priceOk).length,
    edits: { add: missing, change: toChange, removeOrReview: extras.length, total: missing + toChange + extras.length },
    extras,
    unwanted,
    assumptionsCount: assumptions.length,
    assumptionsOk: email.minAssumptions ? assumptions.length >= email.minAssumptions : null,
    rows,
  }
}

const results = []
for (const email of emails) {
  if (only && !only.includes(email.id)) continue
  let rawContent = ''
  let headersAt = 0
  // Keep the model's own text as well as the sanitised draft the form would get.
  const teeFetch: typeof fetch = async (input, init) => {
    const res = await postWithoutHeaderTimeout(input, init)
    headersAt = performance.now() // streaming: headers arrive with the first token
    const copy = res.clone()
    rawContent = await readChatCompletion(copy)
    return res
  }
  const started = performance.now()
  let entry
  const firstToken = () => (headersAt ? Math.round((headersAt - started) / 100) / 10 : null)
  try {
    const result = await draftEstimate(email.text, { env, lang: email.lang, currency: email.currency, fetch: teeFetch })
    const seconds = (performance.now() - started) / 1000
    entry = { id: email.id, kind: email.kind, ok: true, seconds: Math.round(seconds * 10) / 10, firstTokenSeconds: firstToken(), model: result.model, draft: result.draft, score: score(email, result.draft.items, result.draft.assumptions) }
  } catch (error) {
    const seconds = (performance.now() - started) / 1000
    entry = { id: email.id, kind: email.kind, ok: false, seconds: Math.round(seconds * 10) / 10, firstTokenSeconds: firstToken(), error: error instanceof Error ? error.message : String(error) }
  }
  fs.writeFileSync(path.join(outDir, `raw-${email.id}.json`), JSON.stringify({ id: email.id, lang: email.lang, currency: email.currency, modelOutput: rawContent }, null, 2) + '\n')
  results.push(entry)
  console.log(email.id, entry.ok ? `${entry.seconds}s matched ${entry.score!.matched}/${entry.score!.expectedCount} edits ${entry.score!.edits.total}` : `FAILED ${entry.error} after ${entry.seconds}s`)
}

if (!only) {
  fs.writeFileSync(
    path.join(outDir, 'results.json'),
    JSON.stringify({ date: new Date().toISOString(), runtime: 'Ollama (OpenAI-compatible /v1/chat/completions, streaming, temperature 0)', model: env.OLLAMA_MODEL || 'qwen2.5:7b-instruct', results }, null, 2) + '\n',
  )
}
