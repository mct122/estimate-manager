// Read-only smoke test of a deployed demo (default: the public Vercel demo).
// It never creates, edits or deletes estimates; the AI draft endpoint saves nothing.
//   node docs/evidence/smoke-check.cjs [https://estimate-manager-demo.vercel.app]
const assert = require('assert/strict')
const fs = require('fs'),
  path = require('path')
const base = (process.argv[2] || process.env.SMOKE_BASE_URL || 'https://estimate-manager-demo.vercel.app').replace(/\/$/, '')
if (!/^https:\/\//.test(base)) throw new Error('Use an https URL of a deployed demo.')
const CJK = /[぀-ヿ一-鿿]/
const results = []
const metrics = {}

async function test(name, fn) {
  try {
    await fn()
    results.push({ name, pass: true })
    console.log('PASS', name)
  } catch (e) {
    results.push({ name, pass: false, error: e.message })
    console.log('FAIL', name, e.message)
  }
}
const timed = async (url, init) => {
  const t = Date.now()
  const res = await fetch(base + url, init)
  return { res, ms: Date.now() - t }
}
const draft = (body) =>
  fetch(base + '/api/estimates/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

;(async () => {
  await test('home page loads in English', async () => {
    const { res, ms } = await timed('/')
    metrics.homeMs = ms
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.match(html, /<html lang="en"/)
    assert.match(html, /Estimate Manager/)
  })

  await test('sample estimates are listed', async () => {
    const res = await fetch(base + '/api/estimates')
    assert.equal(res.status, 200)
    const rows = await res.json()
    assert.ok(Array.isArray(rows) && rows.length >= 1, `rows: ${rows.length}`)
    for (const r of rows) assert.equal(r.total_amount >= 0, true)
  })

  await test('public demo runs the AI in demo mode (never the paid API)', async () => {
    assert.deepEqual(await (await fetch(base + '/api/estimates/draft')).json(), { mode: 'demo' })
  })

  await test('AI draft returns English rows for lang=en', async () => {
    const res = await draft({ text: 'We need a 5-page corporate website with a contact form and 6 months of maintenance.', lang: 'en' })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.mode, 'demo')
    assert.ok(body.draft.items.length >= 3)
    for (const item of body.draft.items) assert.doesNotMatch(item.description, CJK, item.description)
  })

  await test('AI draft returns Japanese rows for lang=ja', async () => {
    const res = await draft({ text: '5ページのコーポレートサイトを作りたいです。', lang: 'ja' })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.ok(body.draft.items.some((i) => CJK.test(i.description)))
  })

  await test('bad input gets a clear 400, unknown estimate a 404', async () => {
    const empty = await draft({ text: '' })
    assert.equal(empty.status, 400)
    assert.ok((await empty.json()).error)
    assert.equal((await fetch(base + '/api/estimates/999999')).status, 404)
  })

  await test('security headers are sent', async () => {
    const h = (await fetch(base + '/')).headers
    assert.equal(h.get('x-frame-options'), 'DENY')
    assert.equal(h.get('x-content-type-options'), 'nosniff')
    assert.match(h.get('content-security-policy') || '', /frame-ancestors 'none'/)
    assert.equal(h.get('x-powered-by'), null)
  })

  await test('API response time (10 list requests)', async () => {
    const times = []
    for (let i = 0; i < 10; i++) times.push((await timed('/api/estimates')).ms)
    times.sort((a, b) => a - b)
    metrics.listApiMs = { p50: times[4], max: times[9] }
    assert.ok(times[4] < 2000, `p50 ${times[4]} ms`)
  })

  const out = path.join(__dirname, 'smoke-results.json')
  fs.writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), base, results, metrics }, null, 2) + '\n')
  const failed = results.filter((r) => !r.pass).length
  console.log(`${results.length - failed}/${results.length} smoke checks passed`, JSON.stringify(metrics))
  if (failed) process.exitCode = 1
})()
