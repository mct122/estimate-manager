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
    await page.getByText('Estimate', { exact: true }).waitFor()
    await page.getByText('¥110,000').first().waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), 'en')
    await page.reload()
    await page.getByText('Estimate', { exact: true }).waitFor()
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

  const addDays = (iso, days) =>
    new Date(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

  await test('printed CAD estimate: issuer, GST/HST number, valid until, Net 30 and GST 5% in English and Japanese', async () => {
    // Terms are set on the form; the totals come from the server.
    await page.goto(base + '/estimates/new')
    await page.getByLabel('Project name').fill('E-commerce site with Stripe checkout')
    await page.getByLabel(/^Client/).fill('Northwind Trading Inc.')
    assert.equal(await page.getByLabel(/^Valid for/).inputValue(), '30')
    assert.equal(await page.getByLabel(/^Payment terms/).inputValue(), 'net30')
    await page.getByLabel('Line 1 item').fill('Payment integration (person-days)')
    await page.getByLabel('Line 1 quantity').fill('5')
    await page.getByLabel('Line 1 unit price').fill('850')
    await page.getByRole('button', { name: 'Save (draft)' }).click()
    await page.waitForURL(base + '/')
    const rows = await (await page.request.get(base + '/api/estimates?currency=CAD')).json()
    const saved = rows.find((r) => r.title === 'E-commerce site with Stripe checkout')
    await page.goto(base + '/estimates/' + saved.id)
    const doc = page.locator('.estimate-preview')
    await doc.getByText('Northshore Web Studio (demo)').waitFor()
    await doc.getByText('hello@example.com').waitFor()
    assert.equal(await doc.getByTestId('gst-number').innerText(), 'GST/HST No.: 123456789 RT0001 (demo)')
    await doc.getByText('Valid until').waitFor()
    assert.equal(await doc.getByTestId('valid-until').innerText(), addDays(saved.created_at, 30))
    assert.equal(await doc.getByTestId('payment-terms').innerText(), 'Net 30')
    // 4,250 + GST 212.5 -> 213 = 4,463
    await doc.getByText('GST (5%)').waitFor()
    await doc.getByText('CA$213', { exact: true }).waitFor()
    await doc.getByText('CA$4,463').first().waitFor()
    assert.doesNotMatch(await doc.innerText(), CJK)
    await page.emulateMedia({ media: 'print' })
    await page.screenshot({ path: path.join(out, 'print-cad-en.png'), fullPage: true })
    await page.emulateMedia({ media: 'screen' })
    await toggle('日本語').click()
    await doc.getByText('有効期限').waitFor()
    assert.equal(await doc.getByTestId('gst-number').innerText(), 'GST/HST 登録番号: 123456789 RT0001（デモ）')
    assert.equal(await doc.getByTestId('payment-terms').innerText(), '請求書発行から30日以内')
    await doc.getByText('GST（5%）').waitFor()
    await doc.getByText('4,463 カナダドル').first().waitFor()
    await toggle('EN').click()
  })

  await test('printed JPY estimate: consumption tax 10%, no GST/HST number, custom validity and terms in Japanese and English', async () => {
    const created = await (
      await page.request.post(base + '/api/estimates', {
        data: { title: 'Inventory dashboard upgrade', client_name: 'Sakura Foods Co.', currency: 'JPY', tax_rate: 10, valid_days: 14, payment_terms: 'month_end_next', items: [{ description: 'CSV import (person-days)', quantity: 3, unit_price: 70000 }] },
      })
    ).json()
    await page.goto(base + '/estimates/' + created.id)
    const doc = page.locator('.estimate-preview')
    assert.equal(await doc.getByTestId('valid-until').innerText(), addDays(created.created_at, 14))
    assert.equal(await doc.getByTestId('payment-terms').innerText(), 'End of the following month')
    await doc.getByText('Tax (10%)').waitFor()
    await doc.getByText('¥231,000').first().waitFor()
    await toggle('日本語').click()
    await doc.getByText('Northshore Web Studio（デモ）').waitFor()
    assert.equal(await doc.getByTestId('payment-terms').innerText(), '月末締め翌月末払い')
    await doc.getByText('消費税（10%）').waitFor()
    await doc.getByText('21,000 円').waitFor()
    await doc.getByText('231,000 円').first().waitFor()
    assert.doesNotMatch(await doc.innerText(), /GST/)
    assert.equal(await doc.getByTestId('gst-number').count(), 0)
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
    // Quotes from the pasted text keep its language and are marked lang="ja"; the app's own text is checked.
    const result = await page.locator('.ai-result').evaluate((el) => {
      const copy = el.cloneNode(true)
      copy.querySelectorAll('[lang="ja"]').forEach((n) => n.remove())
      document.body.appendChild(copy)
      const text = copy.innerText
      copy.remove()
      return text
    })
    return { result }
  }
  const activeMarks = () => page.locator('mark.ai-mark.is-active').allInnerTexts()

  await test('AI draft (demo) writes English line items in English mode', async () => {
    const { result } = await draftFromSample('Example: App requirements (JA)', 'Draft line items')
    assert.match(result, /Filled \d+ line items into the form\./)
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

  await test('AI draft sources (English): phrases highlighted, rows and phrases linked by hover and keyboard', async () => {
    await draftFromSample('Example: English request', 'Draft line items')
    const region = page.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' })
    await region.waitFor()
    const marks = await page.locator('mark.ai-mark').allInnerTexts()
    assert.ok(marks.includes('Stripe'), JSON.stringify(marks))
    assert.ok(marks.includes('8 pages'), JSON.stringify(marks))
    const row = (name) => page.locator('li.ai-source-item').filter({ hasText: name })
    assert.match(await row('Payment integration').innerText(), /from: “Stripe”, “payment”/)
    assert.match(await row('Project management').innerText(), /no exact source in the text/)
    // Hover a row: its phrases light up.
    await row('Payment integration').hover()
    assert.deepEqual((await activeMarks()).sort(), ['Stripe', 'payment'].sort())
    // Keyboard: Tab from the text box reaches the first phrase, which lights up its row.
    await region.focus()
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => document.activeElement.textContent)
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'MARK')
    const describedBy = await page.evaluate(() => document.activeElement.getAttribute('aria-describedby'))
    assert.ok(describedBy, 'the phrase names its rows')
    assert.ok(await page.locator('li.ai-source-item.is-active').count() >= 1, `no row lit for ${focused}`)
    // Focusing a row lights its phrase.
    await row('Page production').focus()
    assert.deepEqual(await activeMarks(), ['8 pages'])
    const text = await chromeText(page)
    assert.doesNotMatch(text, CJK, text)
    await page.screenshot({ path: path.join(out, 'i18n-ai-sources-en.png') })
    await page.getByRole('button', { name: 'Edit text' }).click()
    assert.match(await page.getByLabel('Project description or email').inputValue(), /Stripe payment/)
  })

  await test('AI draft sources (Japanese): 根拠 labels and highlighted Japanese phrases', async () => {
    await page.goto(base + '/estimates/new')
    await toggle('日本語').click()
    await page.getByRole('button', { name: '例: 問い合わせメール' }).click()
    await page.getByRole('button', { name: '明細を下書きする', exact: true }).click()
    await page.getByRole('region', { name: '入力した文章（各行の根拠を強調表示）' }).waitFor()
    const pageRow = page.locator('li.ai-source-item').filter({ hasText: 'ページ制作' })
    assert.match(await pageRow.innerText(), /根拠：「\d+ページ」/)
    assert.match(await page.locator('li.ai-source-item').filter({ hasText: 'プロジェクト管理' }).innerText(), /本文に該当する箇所なし/)
    await pageRow.hover()
    const lit = await activeMarks()
    assert.ok(lit.length >= 1 && lit.every((m) => /ページ/.test(m)), JSON.stringify(lit))
    await page.screenshot({ path: path.join(out, 'i18n-ai-sources-ja.png') })
    await toggle('EN').click()
  })

  // Deep link from the README: /estimates/new?sample=<slug> pastes a sample and drafts it (demo mode).
  async function openDeepLink(query) {
    const saves = []
    const onRequest = (r) => {
      if (r.method() !== 'GET' && !r.url().endsWith('/api/estimates/draft')) saves.push(r.method() + ' ' + r.url())
    }
    page.on('request', onRequest)
    await page.goto(base + '/estimates/new' + query)
    await page.locator('.ai-result').waitFor()
    page.off('request', onRequest)
    return saves
  }

  await test('deep link ?sample=english-request drafts the sample in English, with sources, and saves nothing', async () => {
    const before = (await (await page.request.get(base + '/api/estimates')).json()).length
    const saves = await openDeepLink('?sample=english-request')
    assert.match(await page.locator('.ai-result-title').innerText(), /Filled \d+ line items into the form\./)
    assert.ok(await page.locator('.ai-result-title').evaluate((el) => el === document.activeElement), 'focus on the result heading')
    const region = page.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' })
    assert.match(await region.innerText(), /Northwind Trading Inc\./)
    assert.ok((await page.locator('mark.ai-mark').allInnerTexts()).includes('Stripe'))
    const items = await page.getByLabel(/^Line \d+ item$/).evaluateAll((els) => els.map((e) => e.value))
    assert.ok(items.some((v) => v.startsWith('Payment integration')), JSON.stringify(items))
    for (const v of items) assert.doesNotMatch(v, CJK, v)
    assert.doesNotMatch(await chromeText(page), CJK)
    assert.deepEqual(saves, [])
    assert.equal((await (await page.request.get(base + '/api/estimates')).json()).length, before, 'nothing saved')
    await page.screenshot({ path: path.join(out, 'deeplink-en.png') })
  })

  await test('deep link ?sample=inquiry-email&lang=ja opens in Japanese and drafts Japanese rows', async () => {
    // Served in Japanese from the server: nothing switches language after load.
    const html = await (await page.request.get(base + '/estimates/new?sample=inquiry-email&lang=ja')).text()
    assert.match(html, /<html lang="ja"/)
    for (const text of ['見積書マネージャー', '明細を下書きする', '案件名']) assert.ok(html.includes(text), text)
    assert.match(await (await page.request.get(base + '/estimates/new?sample=inquiry-email')).text(), /<html lang="en"/)
    const saves = await openDeepLink('?sample=inquiry-email&lang=ja')
    assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
    assert.equal(await toggle('日本語').getAttribute('aria-pressed'), 'true')
    assert.match(await page.locator('.ai-result-title').innerText(), /\d+件の明細をフォームに入れました/)
    assert.ok(await page.locator('.ai-result-title').evaluate((el) => el === document.activeElement))
    await page.getByRole('region', { name: '入力した文章（各行の根拠を強調表示）' }).waitFor()
    const items = await page.getByLabel(/^明細 \d+ 品目名$/).evaluateAll((els) => els.map((e) => e.value))
    assert.ok(items.some((v) => v.startsWith('ページ制作')), JSON.stringify(items))
    assert.deepEqual(saves, [])
    await page.screenshot({ path: path.join(out, 'deeplink-ja.png') })
    await toggle('EN').click()
  })

  await test('?lang=ja on the list, the form and an estimate arrives as Japanese HTML; EN still switches and is saved', async () => {
    const id = (await (await page.request.get(base + '/api/estimates')).json())[0].id
    for (const [url, text] of [['/?lang=ja', '見積書一覧'], ['/estimates/new?lang=ja', '見積書新規作成'], [`/estimates/${id}?lang=ja`, '見積書マネージャー'], [`/estimates/${id}/edit?lang=ja`, '見積書マネージャー'], [`/estimates/${id}/preview?lang=ja`, '見積書マネージャー']]) {
      const html = await (await page.request.get(base + url)).text()
      assert.match(html, /<html lang="ja"/, url)
      assert.match(html, /aria-pressed="true"[^>]*>日本語/, url)
      assert.ok(html.includes(text), `${url}: ${text}`)
    }
    for (const url of ['/', '/estimates/new', '/?lang=en', `/estimates/${id}`]) {
      assert.match(await (await page.request.get(base + url)).text(), /<html lang="en"/, url)
    }
    await page.goto(base + '/?lang=ja')
    await page.getByRole('heading', { name: '見積書一覧' }).waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('lang')), 'ja')
    await toggle('EN').click()
    await page.getByRole('heading', { name: 'Estimates' }).waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('lang')), 'en')
    await page.goto(base + '/')
    await page.getByRole('heading', { name: 'Estimates' }).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  })

  await test('deep link with an unknown or empty sample opens the normal empty form', async () => {
    for (const query of ['?sample=no-such-sample', '?sample=']) {
      await page.goto(base + '/estimates/new' + query)
      await page.locator('.ai-badge').waitFor()
      assert.equal(await page.getByLabel('Project description or email').inputValue(), '', query)
      assert.equal(await page.locator('.ai-result').count(), 0, query)
      assert.equal(await page.locator('.feedback-error').count(), 0, query)
    }
  })

  await test('a duplicate is named in the UI language: "Copy of" in English, [複製] in Japanese', async () => {
    const title = 'Copy check: landing page'
    const made = await page.request.post(base + '/api/estimates', {
      data: { title, client_name: 'Copy Check Ltd.', currency: 'CAD', tax_rate: 5, items: [{ description: 'Design', quantity: 1, unit_price: 900 }] },
    })
    assert.equal(made.status(), 201)
    const source = await made.json()
    const copies = async () =>
      (await (await page.request.get(base + '/api/estimates?client_name=' + encodeURIComponent('Copy Check Ltd.'))).json()).map((x) => x.title)
    // English, from the list row.
    await page.goto(base + '/')
    await toggle('EN').click()
    page.once('dialog', (dialog) => dialog.accept())
    // Duplicate sits in the row's "…" menu.
    await page.getByRole('button', { name: 'More actions for ' + title, exact: true }).click()
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()
    await page.getByText('Estimate duplicated as a draft.').first().waitFor()
    await page.getByRole('row').filter({ hasText: 'Copy of ' + title }).first().waitFor()
    assert.ok((await copies()).includes('Copy of ' + title))
    // Japanese, from the estimate page.
    await page.goto(base + '/estimates/' + source.id)
    await toggle('日本語').click()
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '複製', exact: true }).click()
    await page.waitForURL(base + '/')
    assert.ok((await copies()).includes('[複製] ' + title))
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
