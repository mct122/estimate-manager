// Browser checks for the in-page English / Japanese toggle.
// Runs only against the isolated copy started by src/scripts/browser-test.cjs.
if (process.env.ESTIMATE_BROWSER_TESTS !== 'synthetic-only')
  throw new Error('Use only the isolated app copy (ESTIMATE_BROWSER_TESTS=synthetic-only).')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict')
const out = process.env.ESTIMATE_EVIDENCE_DIR || path.join(__dirname, 'generated')
fs.mkdirSync(out, { recursive: true })
const base = process.env.ESTIMATE_TEST_BASE_URL
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error('Set ESTIMATE_TEST_BASE_URL to the isolated loopback app URL.')

const CJK = /[　-ヿ一-鿿＀-￯]/
const results = []
const errors = []
let browser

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

/** Visible app text without user data (table rows and form values). */
const chromeText = (page) =>
  page.evaluate(() => {
    const root = document.body.cloneNode(true)
    root.querySelectorAll('tbody, input, textarea, select, script, style, [lang="ja"]').forEach((n) => n.remove())
    return root.innerText
  })

;(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE
      ? { executablePath: process.env.BROWSER_EXECUTABLE }
      : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
  })
  // A fresh context has empty storage, like a first-time visitor.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  const toggle = (name) => page.getByRole('group', { name: /Language|表示言語/ }).getByRole('button', { name })

  // Make sure there is at least one estimate to look at.
  const seeded = await page.request.post(base + '/api/estimates', {
    data: {
      title: 'i18n check: website build',
      client_name: 'Sample Client Ltd.',
      tax_rate: 10,
      items: [{ description: 'Frontend work', quantity: 2, unit_price: 50000 }],
    },
  })
  assert.equal(seeded.status(), 201)
  const estimate = await seeded.json()

  await test('first visit shows English by default', async () => {
    await page.goto(base + '/')
    await page.getByRole('heading', { name: 'Estimates' }).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), 'en')
    assert.equal(await toggle('EN').getAttribute('aria-pressed'), 'true')
    assert.equal(await toggle('日本語').getAttribute('aria-pressed'), 'false')
    await page.getByRole('columnheader', { name: 'Client' }).waitFor()
    await page.getByText('¥110,000').first().waitFor()
    const text = await chromeText(page)
    assert.doesNotMatch(text, CJK, text)
    await page.screenshot({ path: path.join(out, 'i18n-list-en.png'), fullPage: true })
  })

  await test('the 日本語 tab switches the page to Japanese', async () => {
    await toggle('日本語').click()
    await page.getByRole('heading', { name: '見積書一覧' }).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
    assert.equal(await toggle('日本語').getAttribute('aria-pressed'), 'true')
    await page.getByRole('columnheader', { name: '顧客名' }).waitFor()
    await page.getByText('110,000 円').first().waitFor()
    await page.screenshot({ path: path.join(out, 'i18n-list-ja.png'), fullPage: true })
  })

  await test('the choice is remembered after reload and on other pages', async () => {
    await page.reload()
    await page.getByRole('heading', { name: '見積書一覧' }).waitFor()
    await page.goto(base + `/estimates/${estimate.id}`)
    await page.getByText('見 積 書').waitFor()
    await page.getByText('110,000 円').first().waitFor()
  })

  await test('EN switches back, including the estimate document', async () => {
    await toggle('EN').click()
    await page.getByText('ESTIMATE', { exact: true }).waitFor()
    await page.getByText('¥110,000').first().waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), 'en')
    await page.reload()
    await page.getByText('ESTIMATE', { exact: true }).waitFor()
  })

  await test('switching language keeps what was typed in the form', async () => {
    await page.goto(base + '/estimates/new')
    await page.getByLabel('Project name').fill('Shop site')
    await page.getByLabel(/^Client/).fill('Example Co.')
    await page.getByLabel('Line 1 item').fill('Design')
    await page.getByLabel('Line 1 quantity').fill('3')
    await page.getByLabel('Line 1 unit price').fill('20000')
    // An untouched new form follows the language: English = CAD with 5% GST.
    await page.getByText('CA$63,000').waitFor()
    await toggle('日本語').click()
    assert.equal(await page.getByLabel('案件名').inputValue(), 'Shop site')
    assert.equal(await page.getByLabel(/^顧客名/).inputValue(), 'Example Co.')
    assert.equal(await page.getByLabel('明細 1 品目名').inputValue(), 'Design')
    await page.getByText('66,000 円').waitFor()
    await toggle('EN').click()
    assert.equal(await page.getByLabel('Line 1 unit price').inputValue(), '20000')
  })

  await test('a CAD estimate with BC PST is saved, filtered, listed and previewed in CAD', async () => {
    await page.goto(base + '/estimates/new')
    await page.getByLabel('Project name').fill('Vancouver bakery site')
    await page.getByLabel(/^Client/).fill('Harbor Lane Bakery')
    assert.equal(await page.getByLabel('Currency').inputValue(), 'CAD')
    assert.equal(await page.getByLabel(/^Tax rate/).inputValue(), '5')
    await page.getByLabel('Line 1 item').fill('UI design (person-days)')
    await page.getByLabel('Line 1 quantity').fill('4')
    await page.getByLabel('Line 1 unit price').fill('750')
    await page.getByRole('columnheader', { name: 'Unit price (CAD)' }).waitFor()
    await page.getByText('CA$3,150').waitFor()
    // 3,000 + GST 150 + PST 210
    await page.getByLabel(/^PST rate/).fill('7')
    await page.getByText('PST (7%)').waitFor()
    await page.getByText('CA$3,360').waitFor()
    await page.getByRole('button', { name: 'Save (draft)' }).click()
    await page.waitForURL(base + '/')
    await page.getByText('CA$3,360').first().waitFor()
    await page.getByLabel('Currency').selectOption('JPY')
    await page.getByRole('link', { name: 'Vancouver bakery site' }).waitFor({ state: 'detached' })
    await page.getByLabel('Currency').selectOption('CAD')
    await page.getByRole('link', { name: 'Vancouver bakery site' }).click()
    await page.locator('.estimate-preview').waitFor()
    await page.getByRole('columnheader', { name: 'Unit price (CAD)' }).waitFor()
    await page.getByText('GST (5%)').waitFor()
    await page.getByText('PST (7%)').waitFor()
    await page.getByText('CA$3,360').first().waitFor()
    await toggle('日本語').click()
    await page.getByText('3,360 カナダドル').first().waitFor()
    await toggle('EN').click()
  })

  await test('validation messages follow the language', async () => {
    await page.goto(base + '/estimates/new')
    await page.getByRole('button', { name: 'Save (draft)' }).click()
    await page.getByText('Project name is required (max 200 characters)').waitFor()
    await toggle('日本語').click()
    await page.getByText('案件名は必須です（200文字以内）').waitFor()
    await toggle('EN').click()
  })

  await test('server errors are shown in the page language (real 404 on save)', async () => {
    // Open the edit form, delete the estimate behind it, then save: the API
    // answers { error, code: "not_found" } and the form translates the code.
    const created = await (
      await page.request.post(base + '/api/estimates', {
        data: { title: 'Deleted while editing', client_name: 'Sample Client Ltd.', currency: 'CAD', tax_rate: 5, items: [{ description: 'Work', quantity: 1, unit_price: 100 }] },
      })
    ).json()
    await page.goto(base + '/estimates/' + created.id + '/edit')
    await page.getByRole('button', { name: 'Update', exact: true }).waitFor()
    await page.request.delete(base + '/api/estimates/' + created.id)
    await page.getByRole('button', { name: 'Update', exact: true }).click()
    const alert = page.locator('.feedback-error[role=alert]')
    await alert.getByText('This estimate no longer exists. It may have been deleted.').waitFor()
    assert.doesNotMatch(await alert.innerText(), CJK)
    await toggle('日本語').click()
    await page.getByRole('button', { name: '更新する', exact: true }).click()
    await alert.getByText('この見積書は見つかりません。削除された可能性があります。').waitFor()
    await toggle('EN').click()
  })

  async function draftFromSample(sampleLabel, runLabel) {
    await page.goto(base + '/estimates/new')
    await page.getByRole('button', { name: sampleLabel }).click()
    await page.getByRole('button', { name: runLabel, exact: true }).click()
    await page.locator('.ai-result').waitFor()
    return { result: await page.locator('.ai-result').innerText() }
  }

  await test('AI draft (demo) writes English line items in English mode', async () => {
    const { result } = await draftFromSample('Example: App requirements (JA)', 'Draft line items')
    assert.match(result, /Filled \d+ line items into the form \(demo mode\)\./)
    const items = await page.getByLabel(/^Line \d+ item$/).evaluateAll((els) => els.map((e) => e.value))
    assert.ok(items.length >= 3, JSON.stringify(items))
    assert.ok(items.some((v) => v.startsWith('Data migration')), JSON.stringify(items))
    for (const v of items) assert.doesNotMatch(v, CJK, v)
    assert.doesNotMatch(result, CJK, result)
    await page.screenshot({ path: path.join(out, 'i18n-ai-draft-en.png'), fullPage: true })
  })

  await test('AI draft (demo) writes Japanese line items in Japanese mode', async () => {
    await page.goto(base + '/estimates/new')
    await toggle('日本語').click()
    const { result } = await draftFromSample('例: 業務アプリの要件', '明細を下書きする')
    assert.match(result, /\d+件の明細をフォームに入れました/)
    const items = await page.getByLabel(/^明細 \d+ 品目名$/).evaluateAll((els) => els.map((e) => e.value))
    assert.ok(items.some((v) => v.startsWith('データ移行')), JSON.stringify(items))
    await toggle('EN').click()
  })

  await test('no browser errors while switching', async () => {
    assert.deepEqual(errors, [])
  })

  fs.writeFileSync(path.join(out, 'i18n-results.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2))
  const failed = results.filter((r) => !r.pass).length
  console.log(`${results.length - failed}/${results.length} language checks passed`)
  if (failed) process.exitCode = 1
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => browser && browser.close())
