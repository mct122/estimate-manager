// Scores the saved raw drafts (eval/draft/results/raw/) against the labels
// and writes eval/draft/results/scores.json. No model is called here.
//   cd src && node --import tsx scripts/draft-eval/report.mts
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import scoreModule from './score.ts'

const { scoreEmail, totals, markdownTable } = scoreModule as unknown as typeof import('./score.ts')
type Labels = import('./score.ts').Labels
type Row = import('./score.ts').Row

const here = path.dirname(fileURLToPath(import.meta.url))
const evalDir = path.resolve(here, '../../../eval/draft')
const labels = JSON.parse(fs.readFileSync(path.join(evalDir, 'labels.json'), 'utf8')) as Labels

const scores = labels.emails.map((label) => {
  const raw = JSON.parse(fs.readFileSync(path.join(evalDir, 'results', 'raw', `${label.id}.json`), 'utf8')) as {
    ok: boolean
    draft?: { items: Row[] }
  }
  return scoreEmail(label, raw.ok && raw.draft ? raw.draft.items : null, labels)
})

const table = markdownTable(scores)
fs.writeFileSync(
  path.join(evalDir, 'results', 'scores.json'),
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
