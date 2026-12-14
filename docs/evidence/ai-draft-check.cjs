// Measures the AI draft panel in a real browser (demo mode, no API key).
// Usage: start the app, then
//   AI_TEST_BASE_URL=http://127.0.0.1:3000 PLAYWRIGHT_MODULE=src/node_modules/playwright node docs/evidence/ai-draft-check.cjs
// For each sample request it records: time from click to filled form,
// how many form fields were filled, and how many characters those fields hold
// (what a salesperson would otherwise type by hand). If the request names
// no client, the script types one, as a user would, before saving.. Writes ai-draft-results.json.
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const base = process.env.AI_TEST_BASE_URL || 'http://127.0.0.1:3000'
const outDir = process.env.AI_EVIDENCE_DIR || __dirname
const shots = path.join(outDir, '..', 'screenshots')

;(async () => {
  const browser = await chromium.launch(
    process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: process.env.BROWSER_CHANNEL || 'chrome' },
  )
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  // Measured in Japanese (the original case study); the app itself opens in English.
  await page.addInitScript(() => window.localStorage.setItem('lang', 'ja'))
  const results = []
  await page.goto(base + '/')
  await page.screenshot({ path: path.join(shots, 'demo-list.png'), fullPage: true })

  for (let sample = 0; sample < 3; sample++) {
    await page.goto(base + '/invoices/new')
    await page.getByRole('button', { name: /明細をAIで下書き/ }).click()
    const sampleButton = page.locator('.ai-samples button').nth(sample)
    const label = (await sampleButton.textContent()).replace(/^例: /, '')
    await sampleButton.click()
    const inputChars = (await page.getByLabel('案件の説明・メール本文').inputValue()).length

    const started = performance.now()
    await page.getByRole('button', { name: '明細を下書きする' }).click()
    await page.getByRole('status').waitFor()
    const elapsedMs = Math.round(performance.now() - started)

    const values = await page.evaluate(() => {
      const read = (sel) => [...document.querySelectorAll(sel)].map((el) => el.value)
      return [
        document.querySelector('#title').value,
        document.querySelector('#client_name').value,
        ...read('.items-table input'),
      ].filter((v) => v.trim() !== '')
    })
    const rows = await page.locator('.items-table tbody tr').count()
    if (sample === 0) {
      await page.screenshot({ path: path.join(shots, 'ai-draft.png'), fullPage: true })
    }

    // The draft must save through the normal form. The only edit allowed is
    // typing a client name when the request did not contain one.
    const clientFound = (await page.locator('#client_name').inputValue()).trim() !== ''
    if (!clientFound) await page.locator('#client_name').fill('Sample client')
    await page.getByRole('button', { name: '保存（下書き）' }).click()
    await page.waitForURL(base + '/')

    results.push({
      sample: label,
      inputChars,
      lineItems: rows,
      fieldsFilled: values.length,
      charactersFilled: values.join('').length,
      clickToFilledMs: elapsedMs,
      clientNameFound: clientFound,
      saved: true,
    })
    console.log('PASS', JSON.stringify(results.at(-1)))
  }

  await browser.close()
  const file = path.join(outDir, 'ai-draft-results.json')
  fs.writeFileSync(
    file,
    JSON.stringify({ mode: 'demo', date: new Date().toISOString(), environment: `${process.platform} ${process.version}, next start (production build), Google Chrome via Playwright`, results }, null, 2) + '\n',
  )
  console.log('Wrote', file)
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
