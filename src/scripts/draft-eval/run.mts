// Runs the 20 fictional emails in eval/draft/emails/ through the app's own
// local-model drafter (lib/ai-estimate.ts draftEstimate, AI_PROVIDER=ollama):
// same system prompt, same JSON schema, temperature 0, same validation.
// Free: it only talks to Ollama on this PC and refuses cloud models.
//   cd src && node --import tsx scripts/draft-eval/run.mts
// Writes eval/draft/results/raw/<id>.json and eval/draft/results/run.json.
// EVAL_ONLY=e01,j02 runs a subset (run.json is then not rewritten).
// EVAL_RUN=after-fix writes to eval/draft/results/after-fix/ instead, so an
// earlier run is kept for comparison.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import aiModule from '../../lib/ai-estimate.ts'

// src/ is CommonJS for Node, so the module arrives as one default export.
const { draftEstimate, readChatCompletion, postWithoutHeaderTimeout, localModelConfig } =
  aiModule as unknown as typeof import('../../lib/ai-estimate.ts')

const here = path.dirname(fileURLToPath(import.meta.url))
const evalDir = path.resolve(here, '../../../eval/draft')
const outDir = path.join(evalDir, 'results', ...(process.env.EVAL_RUN ? [process.env.EVAL_RUN] : []))
const rawDir = path.join(outDir, 'raw')
fs.mkdirSync(rawDir, { recursive: true })
const labels = JSON.parse(fs.readFileSync(path.join(evalDir, 'labels.json'), 'utf8')) as {
  emails: { id: string; lang: 'en' | 'ja'; currency: 'JPY' | 'CAD' }[]
}
const only = process.env.EVAL_ONLY?.split(',')

const env = {
  AI_PROVIDER: 'ollama',
  OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
  OLLAMA_MODEL: process.env.OLLAMA_MODEL,
  // A longer wait only helps when another job shares the local server; the request is the same.
  OLLAMA_TIMEOUT_MS: process.env.OLLAMA_TIMEOUT_MS,
}
const config = localModelConfig(env)
if (/cloud/i.test(config.model)) throw new Error('Local models only')
const origin = new URL(config.baseUrl).origin
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) throw new Error('Local Ollama only')

// Record exactly which weights answered.
const tags = (await (await fetch(`${origin}/api/tags`)).json()) as { models: { name: string; digest: string; details?: unknown }[] }
const weights = tags.models.find((m) => m.name === config.model)
if (!weights) throw new Error(`Model ${config.model} is not installed`)
const version = ((await (await fetch(`${origin}/api/version`)).json()) as { version: string }).version

const runs = []
for (const email of labels.emails) {
  if (only && !only.includes(email.id)) continue
  const text = fs.readFileSync(path.join(evalDir, 'emails', `${email.id}.txt`), 'utf8')
  // Keep the model's own text (every call, including a language retry) as well as the sanitised draft the form would get.
  const modelOutputs: string[] = []
  const teeFetch: typeof fetch = async (input, init) => {
    const res = await postWithoutHeaderTimeout(input, init)
    modelOutputs.push(await readChatCompletion(res.clone()))
    return res
  }
  const started = performance.now()
  let entry: Record<string, unknown>
  try {
    const result = await draftEstimate(text, { env, lang: email.lang, currency: email.currency, fetch: teeFetch })
    entry = { id: email.id, ok: true, model: result.model, draft: result.draft, ...(result.warnings ? { warnings: result.warnings } : {}) }
  } catch (error) {
    entry = { id: email.id, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  entry.seconds = Math.round((performance.now() - started) / 100) / 10
  fs.writeFileSync(path.join(rawDir, `${email.id}.json`), JSON.stringify({ ...entry, lang: email.lang, currency: email.currency, modelCalls: modelOutputs.length, modelOutput: modelOutputs[modelOutputs.length - 1] ?? '', ...(modelOutputs.length > 1 ? { firstModelOutput: modelOutputs[0] } : {}) }, null, 2) + '\n')
  runs.push({ id: email.id, ok: entry.ok, seconds: entry.seconds, modelCalls: modelOutputs.length })
  console.log(email.id, entry.ok ? `ok ${entry.seconds}s` : `FAILED ${entry.error} after ${entry.seconds}s`)
}

if (!only) {
  fs.writeFileSync(
    path.join(outDir, 'run.json'),
    JSON.stringify(
      {
        date: new Date().toISOString(),
        drafter: 'src/lib/ai-estimate.ts draftEstimate (AI_PROVIDER=ollama), as in the app at this commit',
        commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
        request: 'OpenAI-compatible /v1/chat/completions, streaming, temperature 0, json_schema output; the app sets no seed',
        ollamaVersion: version,
        model: weights.name,
        digest: weights.digest,
        details: weights.details,
        runs,
      },
      null,
      2,
    ) + '\n',
  )
}
