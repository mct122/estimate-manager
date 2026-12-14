if (process.env.ESTIMATE_BROWSER_TESTS !== 'synthetic-only')
  throw new Error(
    'Use only a new isolated app copy with an empty synthetic database. Set ESTIMATE_BROWSER_TESTS=synthetic-only after checking the target.',
  )
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict')
const out =
  process.env.ESTIMATE_EVIDENCE_DIR || path.join(__dirname, 'generated')
fs.mkdirSync(out, { recursive: true })
const base = process.env.ESTIMATE_TEST_BASE_URL
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error(
    'Set ESTIMATE_TEST_BASE_URL to the explicitly isolated loopback app URL.',
  )
let browser
;(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE
      ? { executablePath: process.env.BROWSER_EXECUTABLE }
      : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  // These flows use the Japanese labels; the app itself opens in English.
  await page.addInitScript(() => window.localStorage.setItem('lang', 'ja'))
  const api = page.request
  const results = []
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('dialog', (dialog) => dialog.accept())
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
  const body = {
    title: '検証用：Webサイト改修',
    client_name: '架空サンプル商店',
    tax_rate: 3,
    notes: '画面検証用の架空データです。',
    items: [
      {
        description: 'フロントエンド実装（架空）',
        quantity: 1,
        unit_price: 333,
      },
    ],
  }
  // This script targets the explicitly isolated validation app. It never clears a database.
  let id
  await test('create via browser and round 333 at 3% to 343', async () => {
    await page.goto(base + '/estimates/new')
    await page.getByLabel('案件名').fill(body.title)
    await page.getByLabel(/^顧客名/).fill(body.client_name)
    await page.getByLabel('税率').fill('3')
    await page
      .getByLabel('明細 1 品目名', { exact: true })
      .fill(body.items[0].description)
    await page.getByLabel('明細 1 単価', { exact: true }).fill('333')
    await page
      .getByRole('button', { name: '保存（下書き）', exact: true })
      .click()
    await page.waitForURL(base + '/')
    await page.getByText(body.title, { exact: true }).waitFor()
    const rows = await (
      await api.get(
        base +
          '/api/estimates?client_name=' +
          encodeURIComponent(body.client_name),
      )
    ).json()
    const inv = rows.find((x) => x.title === body.title)
    id = inv.id
    assert.equal(inv.total_amount, 343)
  })
  await test('edit recalculates total and retains sent status', async () => {
    await api.patch(base + '/api/estimates/' + id + '/status', {
      data: { status: 'sent' },
    })
    await page.goto(base + '/estimates/' + id + '/edit')
    await page.getByLabel('明細 1 数量', { exact: true }).fill('2')
    await page.getByRole('button', { name: '更新する', exact: true }).click()
    await page.waitForURL(base + '/')
    const inv = await (await api.get(base + '/api/estimates/' + id)).json()
    assert.equal(inv.total_amount, 686)
    assert.equal(inv.status, 'sent')
  })
  await test('status mutation removes row from active filter', async () => {
    await page.getByRole('button', { name: '送付済み', exact: true }).click()
    await page.getByText(body.title, { exact: true }).waitFor()
    await page
      .getByRole('row')
      .filter({ has: page.getByText(body.title, { exact: true }) })
      .getByRole('combobox')
      .selectOption('won')
    await page
      .getByText(body.title, { exact: true })
      .waitFor({ state: 'detached' })
    assert.equal(
      (await (await api.get(base + '/api/estimates/' + id)).json()).status,
      'won',
    )
  })
  await test('pipeline summary shows the new win without a reload', async () => {
    const [jpy] = await (
      await api.get(base + '/api/estimates/summary?currency=JPY')
    ).json()
    assert.ok(jpy.won_this_month.amount >= 686, 'the win counts this month')
    const summary = page.getByRole('region', { name: '案件の状況' })
    await summary
      .getByText(jpy.won_this_month.amount.toLocaleString('ja-JP') + ' 円', {
        exact: true,
      })
      .first()
      .waitFor()
    await summary.getByText(jpy.win_rate + '%', { exact: true }).first().waitFor()
  })
  await test('duplicate is single-flight and resets to draft', async () => {
    await page.goto(base + '/estimates/' + id)
    await page.locator('.estimate-preview').waitFor()
    let calls = 0
    await page.route('**/api/estimates/' + id + '/duplicate', async (route) => {
      calls++
      await new Promise((r) => setTimeout(r, 400))
      await route.continue()
    })
    const button = page.getByRole('button', { name: '複製', exact: true })
    await button.evaluate((el) => {
      el.click()
      el.click()
    })
    await page.waitForURL(base + '/')
    assert.equal(calls, 1)
    await page.unroute('**/api/estimates/' + id + '/duplicate')
    const copies = await (
      await api.get(
        base +
          '/api/estimates?client_name=' +
          encodeURIComponent(body.client_name),
      )
    ).json()
    assert.equal(
      copies.filter((x) => x.title === '[複製] ' + body.title).length,
      1,
    )
    assert.equal(
      copies.find((x) => x.title === '[複製] ' + body.title).status,
      'draft',
    )
  })
  await test('synchronous repeated save clicks create one estimate', async () => {
    await page.goto(base + '/estimates/new')
    await page.getByLabel('案件名').fill('二重送信検証（架空）')
    await page.getByLabel(/^顧客名/).fill(body.client_name)
    await page.getByLabel('明細 1 品目名', { exact: true }).fill('合成品目')
    let calls = 0
    await page.route('**/api/estimates', async (route) => {
      if (route.request().method() === 'POST') {
        calls++
        await new Promise((r) => setTimeout(r, 300))
      }
      await route.continue()
    })
    await page
      .getByRole('button', { name: '保存（下書き）', exact: true })
      .evaluate((button) => {
        button.click()
        button.click()
      })
    await page.waitForURL(base + '/')
    assert.equal(calls, 1)
    await page.unroute('**/api/estimates')
    const rows = await (await api.get(base + '/api/estimates')).json()
    assert.equal(
      rows.filter((x) => x.title === '二重送信検証（架空）').length,
      1,
    )
  })
  await test('save failure retains input and shows actionable error', async () => {
    await page.goto(base + '/estimates/new')
    await page.getByLabel('案件名').fill('架空：通信失敗テスト')
    await page.getByLabel(/^顧客名/).fill('架空顧客')
    await page.getByLabel('明細 1 品目名', { exact: true }).fill('架空品目')
    await page.route('**/api/estimates', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ error: '検証用：一時的に保存できません' }),
          })
        : route.continue(),
    )
    await page
      .getByRole('button', { name: '保存（下書き）', exact: true })
      .click()
    await page.locator('.feedback-error[role=alert]').waitFor()
    assert.equal(
      await page.getByLabel('案件名').inputValue(),
      '架空：通信失敗テスト',
    )
    assert.equal(
      await page
        .getByRole('button', { name: '保存（下書き）', exact: true })
        .isEnabled(),
      true,
    )
    await page.unroute('**/api/estimates')
  })
  await test('invalid quantity and unsafe total are blocked before POST', async () => {
    let posts = 0
    await page.route('**/api/estimates', (route) => {
      if (route.request().method() === 'POST') posts++
      return route.continue()
    })
    await page.getByLabel('明細 1 数量', { exact: true }).fill('1.5')
    await page
      .getByRole('button', { name: '保存（下書き）', exact: true })
      .click()
    await page
      .getByText('数量は1以上の整数を入力してください', { exact: true })
      .waitFor()
    await page.getByLabel('明細 1 数量', { exact: true }).fill('2')
    await page
      .getByLabel('明細 1 単価', { exact: true })
      .fill('9007199254740991')
    await page
      .getByRole('button', { name: '保存（下書き）', exact: true })
      .click()
    await page.locator('.feedback-error[role=alert]').waitFor()
    assert.equal(posts, 0)
    await page.unroute('**/api/estimates')
  })
  await test('list failure is distinct from empty results and retry works', async () => {
    // The list always asks for a page (?sort=...&page=...), so match the query.
    await page.route('**/api/estimates?*', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: '{"error":"synthetic"}',
      }),
    )
    await page.goto(base + '/')
    await page.locator('.feedback-error[role=alert]').waitFor()
    assert.equal(await page.locator('.empty-state').count(), 0)
    await page.unroute('**/api/estimates?*')
    await page.getByRole('button', { name: '再試行', exact: true }).click()
    await page.locator('.table-wrap').waitFor()
  })
  await test('newest search wins over delayed earlier response', async () => {
    const fixture = {
      id: 9999,
      title: 'Synthetic fast response',
      client_name: 'Fast',
      status: 'draft',
      total_amount: 0,
      created_at: '2026-10-15T00:00:00Z',
    }
    await page.route('**/api/estimates?*', async (route) => {
      const q = new URL(route.request().url()).searchParams.get('client_name')
      if (q === 'Slow' || q === 'Fast') {
        await new Promise((r) => setTimeout(r, q === 'Slow' ? 600 : 20))
        try {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([
              {
                ...fixture,
                title:
                  q === 'Fast'
                    ? 'Synthetic fast response'
                    : 'Synthetic stale response',
              },
            ]),
          })
        } catch {}
      } else await route.continue()
    })
    await page.getByRole('textbox', { name: '顧客名で検索' }).fill('Slow')
    await page.waitForTimeout(80)
    await page.getByRole('textbox', { name: '顧客名で検索' }).fill('Fast')
    await page.getByText('Synthetic fast response', { exact: true }).waitFor()
    await page.waitForTimeout(700)
    assert.equal(
      await page.getByText('Synthetic stale response', { exact: true }).count(),
      0,
    )
    await page.unroute('**/api/estimates?*')
  })
  await test('mutation refresh uses the newest search condition', async () => {
    await page.goto(base + '/')
    await page.getByText(body.title, { exact: true }).waitFor()
    await page.route('**/api/estimates/' + id + '/status', async (route) => {
      await new Promise((r) => setTimeout(r, 500))
      await route.continue()
    })
    await page
      .getByRole('row')
      .filter({ has: page.getByText(body.title, { exact: true }) })
      .getByRole('combobox')
      .selectOption('sent')
    await page
      .getByRole('textbox', { name: '顧客名で検索' })
      .fill('存在しない架空顧客')
    await page.locator('.empty-state').waitFor()
    await page.waitForTimeout(800)
    assert.equal(await page.getByText(body.title, { exact: true }).count(), 0)
    assert.match(await page.locator('.empty-state').innerText(), /条件に一致/)
    await page.unroute('**/api/estimates/' + id + '/status')
  })
  await test('mobile line entry is usable at 375px and 320px', async () => {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(base + '/estimates/new')
      await page.getByLabel('案件名').waitFor()
      const size = await page.evaluate(() => ({
        viewport: innerWidth,
        width: document.documentElement.scrollWidth,
        input: document
          .querySelector('.items-table input')
          .getBoundingClientRect().width,
      }))
      assert.ok(size.width <= size.viewport)
      assert.ok(size.input >= 200)
      if (width === 375) {
        await page.getByLabel('案件名').fill('架空：店舗サイト制作')
        await page.getByLabel(/^顧客名/).fill('架空サンプル商店')
        await page
          .getByLabel('明細 1 品目名', { exact: true })
          .fill('レスポンシブ画面制作')
        await page.getByLabel('明細 1 単価', { exact: true }).fill('120000')
        await page.screenshot({
          path: path.join(out, 'mobile-form.png'),
          fullPage: true,
        })
      }
    }
  })
  await test('documented preview URL and long print content fit A4', async () => {
    const inv = await (
      await api.post(base + '/api/estimates', {
        data: {
          ...body,
          title: '印刷検証用（架空）',
          items: [
            {
              description: 'UnbrokenSyntheticDescription'.repeat(15),
              quantity: 1,
              unit_price: 100,
            },
          ],
        },
      })
    ).json()
    await page.setViewportSize({ width: 1000, height: 900 })
    await page.goto(base + '/estimates/' + inv.id + '/preview')
    await page.locator('.estimate-preview').waitFor()
    await page.emulateMedia({ media: 'print' })
    const size = await page.evaluate(() => ({
      preview: document
        .querySelector('.estimate-preview')
        .getBoundingClientRect().width,
      table: document.querySelector('.preview-items').getBoundingClientRect()
        .width,
      header: getComputedStyle(document.querySelector('.app-header')).display,
      buttons: getComputedStyle(
        document.querySelector('.preview-actions').parentElement,
      ).display,
    }))
    assert.ok(size.table <= size.preview + 1)
    assert.equal(size.header, 'none')
    assert.equal(size.buttons, 'none')
    await page.pdf({
      path: path.join(out, 'print-long.pdf'),
      preferCSSPageSize: true,
    })
    await page.emulateMedia({ media: 'screen' })
  })
  await test('multi-page print preserves 60 rows and final totals', async () => {
    const inv = await (
      await api.post(base + '/api/estimates', {
        data: {
          ...body,
          title: '改ページ検証（架空）',
          items: Array.from({ length: 60 }, (_, i) => ({
            description: '架空明細 ' + String(i + 1).padStart(2, '0'),
            quantity: 1,
            unit_price: 100,
          })),
        },
      })
    ).json()
    await page.goto(base + '/estimates/' + inv.id)
    await page.locator('.preview-items tbody tr').nth(59).waitFor()
    await page.emulateMedia({ media: 'print' })
    await page.pdf({
      path: path.join(out, 'print-multipage.pdf'),
      preferCSSPageSize: true,
    })
    await page.emulateMedia({ media: 'screen' })
    assert.equal(inv.total_amount, 6180)
  })
  await test('detail delete removes only its estimate', async () => {
    const inv = await (
      await api.post(base + '/api/estimates', {
        data: { ...body, title: '削除専用（架空）' },
      })
    ).json()
    await page.goto(base + '/estimates/' + inv.id)
    await page.locator('.estimate-preview').waitFor()
    await page.getByRole('button', { name: '削除', exact: true }).click()
    await page.waitForURL(base + '/')
    assert.equal(
      (await api.get(base + '/api/estimates/' + inv.id)).status(),
      404,
    )
    assert.equal((await api.get(base + '/api/estimates/' + id)).status(), 200)
  })
  await test('missing estimate shows an explicit error', async () => {
    await page.goto(base + '/estimates/999999999/edit')
    await page.locator('.feedback-error[role=alert]').waitFor()
    assert.match(
      await page.locator('.feedback-error[role=alert]').innerText(),
      /見つかりません/,
    )
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(base + '/')
  await page
    .getByRole('textbox', { name: '顧客名で検索' })
    .fill(body.client_name)
  await page.getByText(body.title, { exact: true }).waitFor()
  await page.screenshot({
    path: path.join(out, 'desktop-list.png'),
    fullPage: true,
  })
  await page.goto(base + '/estimates/' + id + '/preview')
  await page.locator('.estimate-preview').waitFor()
  await page.screenshot({
    path: path.join(out, 'desktop-preview.png'),
    fullPage: true,
  })
  await test('legacy /api/invoices paths still work as aliases', async () => {
    const current = await (await api.get(base + '/api/estimates')).json()
    const legacy = await api.get(base + '/api/invoices')
    assert.equal(legacy.status(), 200)
    assert.equal(legacy.headers()['deprecation'], 'true')
    assert.deepEqual(await legacy.json(), current)
    const one = await api.get(base + '/api/invoices/' + id)
    assert.equal(one.status(), 200)
    assert.equal((await one.json()).id, id)
    await page.goto(base + '/invoices/' + id + '/preview')
    await page.locator('.estimate-preview').waitFor()
    assert.match(page.url(), new RegExp('/estimates/' + id + '/preview$'))
  })
  await test('no uncaught browser exceptions', async () =>
    assert.deepEqual(errors, []))
  fs.writeFileSync(
    path.join(out, 'browser-final.json'),
    JSON.stringify({ browser: browser.version(), results }, null, 2),
  )
  console.log(
    'RESULT',
    results.filter((x) => x.pass).length + '/' + results.length,
  )
  if (results.some((x) => !x.pass)) process.exitCode = 1
})()
  .catch((e) => {
    console.error(e.stack)
    process.exitCode = 1
  })
  .finally(async () => {
    if (browser) await browser.close()
  })
