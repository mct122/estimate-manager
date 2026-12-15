// Scores the saved raw drafts (eval/draft/results/raw/) against the labels
// and writes eval/draft/results/scores.json. No model is called here.
//   cd src && node --import tsx scripts/draft-eval/report.mts
// EVAL_RUN=after-fix scores eval/draft/results/after-fix/ instead and prints
// it next to the first run.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import scoreModule from './score.ts'

const { scoreEmail, totals, markdownTable, markdownCompare } = scoreModule as unknown as typeof import('./score.ts')
type Labels = import('./score.ts').Labels
type Row = import('./score.ts').Row

const here = path.dirname(fileURLToPath(import.meta.url))
const evalDir = path.resolve(here, '../../../eval/draft')
const labels = JSON.parse(fs.readFileSync(path.join(evalDir, 'labels.json'), 'utf8')) as Labels
const runDir = (name?: string) => path.join(evalDir, 'results', ...(name ? [name] : []))
const run = process.env.EVAL_RUN

const scoreRun = (dir: string) =>
  labels.emails.map((label) => {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'raw', `${label.id}.json`), 'utf8')) as {
      ok: boolean
      draft?: { items: Row[] }
    }
    return scoreEmail(label, raw.ok && raw.draft ? raw.draft.items : null, labels)
  })

const scores = scoreRun(runDir(run))
const table = run ? markdownCompare(scoreRun(runDir()), scores) : markdownTable(scores)
fs.writeFileSync(
  path.join(runDir(run), 'scores.json'),
  JSON.stringify({ totals: totals(scores), byLanguage: { en: totals(scores.filter((s) => s.lang === 'en')), ja: totals(scores.filter((s) => s.lang === 'ja')) }, emails: scores }, null, 2) + '\n',
)
console.log(table)
console.log()
for (const s of scores) {
  console.log(
    `${s.id} ${s.lang}/${s.currency} found ${s.found}/${s.expected} unit ${s.unitOk} qty ${s.qtyOk}/${s.qtyScored} price ${s.priceOk} rows ${s.drafted} extra ${s.extra} forbidden ${s.forbidden}` +
      (s.missed.length ? ` missed: ${s.missed.join('; ')}` : ''),
  )
  for (const r of s.rows) if (r.kind !== 'matched') console.log(`    ${r.kind}: ${r.description}`)
}
