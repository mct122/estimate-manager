// System-level quality checks: accessibility (axe), keyboard use, XSS,
// security headers, error pages and performance with 300 estimates.
// Runs only against the isolated copy started by src/scripts/browser-test.cjs.
if (process.env.ESTIMATE_BROWSER_TESTS !== 'synthetic-only')
  throw new Error('Use only the isolated app copy (ESTIMATE_BROWSER_TESTS=synthetic-only).')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { AxeBuilder } = require(process.env.AXE_MODULE || '@axe-core/playwright')
const fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict')
const out = process.env.ESTIMATE_EVIDENCE_DIR || path.join(__dirname, 'generated')
fs.mkdirSync(out, { recursive: true })
const base = process.env.ESTIMATE_TEST_BASE_URL
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error('Set ESTIMATE_TEST_BASE_URL to the isolated loopback app URL.')

const results = []
const metrics = {}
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
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

;(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE
      ? { executablePath: process.env.BROWSER_EXECUTABLE }
      : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
  })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  page.on('dialog', (d) => d.dismiss())
  const api = page.request

  const create = async (data) => {
    const res = await api.post(base + '/api/estimates', { data })
    assert.equal(res.status(), 201, await res.text())
    return res.json()
  }
  const sample = await create({
    title: 'Quality check: shop site',
    client_name: 'Sample Client Ltd.',
    tax_rate: 10,
    notes: 'Fictional data for automated checks',
    items: [{ description: 'Design', quantity: 2, unit_price: 50000 }],
  })

  await test('security headers on pages and API, no X-Powered-By', async () => {
    for (const url of ['/', '/estimates/new', `/estimates/${sample.id}`, '/api/estimates']) {
      const res = await api.get(base + url)
      const h = res.headers()
      assert.equal(h['x-frame-options'], 'DENY', url)
      assert.equal(h['x-content-type-options'], 'nosniff', url)
      assert.match(h['content-security-policy'] || '', /frame-ancestors 'none'/, url)
      assert.ok(h['referrer-policy'], url)
      assert.equal(h['x-powered-by'], undefined, url)
    }
  })

  await test('HTML in user data is shown as text and never runs', async () => {
    const payload = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>'
    const evil = await create({
      title: payload,
      client_name: payload,
      tax_rate: 10,
      notes: payload,
      items: [{ description: payload, quantity: 1, unit_price: 1 }],
    })
    for (const url of ['/', `/estimates/${evil.id}`, `/estimates/${evil.id}/edit`]) {
      await page.goto(base + url)
      await page.waitForLoadState('networkidle')
      assert.equal(await page.evaluate(() => window.__xss), undefined, url)
      assert.equal(await page.locator('img[src="x"]').count(), 0, url)
    }
    await page.goto(base + `/estimates/${evil.id}`)
    await page.getByText(payload).first().waitFor()
  })

  await test('SQL-like search text is treated as plain text', async () => {
    for (const q of ["' OR 1=1 --", '%', '_', '"; DROP TABLE estimates; --']) {
      const res = await api.get(base + '/api/estimates?client_name=' + encodeURIComponent(q))
      assert.equal(res.status(), 200, q)
      // Only rows whose client name literally contains the text may match.
      for (const row of await res.json()) assert.ok(row.client_name.includes(q), q + ' matched ' + row.client_name)
    }
    assert.ok((await (await api.get(base + '/api/estimates')).json()).length >= 2, 'table still there')
  })

  await test('API rejects malformed and oversized input without crashing', async () => {
    const bad = [
      [{ headers: { 'Content-Type': 'application/json' }, data: '{' }, 400],
      [{ data: { title: 'x' } }, 400],
      [{ data: { title: 'x', client_name: 'y', tax_rate: 10, items: Array.from({ length: 2 }, () => ({ description: 'z', quantity: 1e20, unit_price: 1 })) } }, 400],
      [{ data: { title: 'x'.repeat(201), client_name: 'y', tax_rate: 10, items: [{ description: 'z', quantity: 1, unit_price: 1 }] } }, 400],
    ]
    for (const [options, status] of bad) assert.equal((await api.post(base + '/api/estimates', options)).status(), status)
    assert.equal((await api.post(base + '/api/estimates/draft', { data: { text: 'x'.repeat(8001) } })).status(), 400)
  })

  await test('unknown estimate and unknown page return 404', async () => {
    assert.equal((await api.get(base + '/api/estimates/999999')).status(), 404)
    assert.equal((await api.get(base + '/api/estimates/abc')).status(), 404)
    assert.equal((await api.get(base + '/no-such-page')).status(), 404)
    await page.goto(base + '/estimates/999999')
    await page.getByText('Estimate not found.').waitFor()
  })

  // Accessibility: WCAG 2.1 A/AA rules from axe-core, in both languages.
  const a11y = []
  for (const lang of ['en', 'ja']) {
    for (const [name, url, prepare] of [
      ['list', '/'],
      ['new form + AI panel', '/estimates/new', async () => page.locator('.ai-hero').waitFor()],
      ['estimate', `/estimates/${sample.id}`],
      ['edit form', `/estimates/${sample.id}/edit`],
    ]) {
      await test(`accessibility (axe, WCAG 2.1 AA): ${name} [${lang}]`, async () => {
        await page.goto(base + url)
        await page.evaluate((l) => localStorage.setItem('lang', l), lang)
        await page.reload()
        await page.waitForLoadState('networkidle')
        if (prepare) await prepare()
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        a11y.push({ page: name, lang, violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })) })) })
        assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}): ${v.help}`), [])
      })
    }
  }
  // The list row's "…" menu (Duplicate, Delete): WAI-ARIA menu button with real keys.
  const rowMenu = (p, title) => p.getByRole('button', { name: `More actions for ${title}`, exact: true })
  const focused = (p) => p.evaluate(() => (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '').trim())
  await test('row "…" menu: Enter, Space and arrows open it; arrows, Home, End move; Esc and Tab close; one open at a time', async () => {
    await page.evaluate(() => localStorage.setItem('lang', 'en'))
    await page.goto(base + '/')
    const button = rowMenu(page, sample.title)
    await button.waitFor()
    assert.equal(await button.getAttribute('aria-haspopup'), 'menu')
    assert.equal(await button.getAttribute('aria-expanded'), 'false')
    const menu = page.locator(`[id="${await button.getAttribute('aria-controls')}"]`)
    assert.equal(await menu.getAttribute('role'), 'menu')
    // Count layout shifts while the menu opens and closes: it is position: fixed, so none.
    await page.evaluate(() => {
      window.__menuShift = 0
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__menuShift += e.value }).observe({ type: 'layout-shift', buffered: false })
    })
    await button.focus()
    await page.keyboard.press('Enter')
    await menu.waitFor()
    assert.equal(await button.getAttribute('aria-expanded'), 'true')
    assert.equal(await focused(page), 'Duplicate', 'Enter opens on the first item')
    await page.keyboard.press('ArrowDown')
    assert.equal(await focused(page), 'Delete')
    await page.keyboard.press('ArrowDown')
    assert.equal(await focused(page), 'Duplicate', 'ArrowDown wraps')
    await page.keyboard.press('End')
    assert.equal(await focused(page), 'Delete')
    await page.keyboard.press('Home')
    assert.equal(await focused(page), 'Duplicate')
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await focused(page), `More actions for ${sample.title}`, 'Escape returns focus to the button')
    await page.keyboard.press('Space')
    await menu.waitFor()
    assert.equal(await focused(page), 'Duplicate', 'Space opens on the first item')
    await page.keyboard.press('Escape')
    await page.keyboard.press('ArrowUp')
    await menu.waitFor()
    assert.equal(await focused(page), 'Delete', 'ArrowUp opens on the last item')
    await page.keyboard.press('Tab')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await button.getAttribute('aria-expanded'), 'false', 'Tab closes the menu')
    assert.notEqual(await focused(page), 'Delete', 'focus left the menu')
    // Mouse: open one, then another; then click outside.
    await button.click()
    await menu.waitFor()
    const other = page.locator('tbody tr').filter({ hasNotText: sample.title }).first().getByRole('button', { name: /^More actions for / })
    await other.click()
    assert.equal(await page.locator('[role="menu"]:not([hidden])').count(), 1, 'only one menu open')
    assert.equal(await button.getAttribute('aria-expanded'), 'false')
    assert.equal(await other.getAttribute('aria-expanded'), 'true')
    await page.getByRole('heading', { name: 'Estimates' }).click()
    assert.equal(await page.locator('[role="menu"]:not([hidden])').count(), 0, 'a click outside closes it')
    assert.equal(await page.evaluate(() => window.__menuShift), 0, 'opening the menu moves nothing')
    // Delete keeps its confirm step: this page dismisses dialogs, so nothing is deleted.
    let asked = ''
    page.once('dialog', (d) => { asked = d.message() })
    await button.click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.waitForTimeout(200)
    assert.match(asked, /^Delete this estimate\?/)
    assert.equal((await api.get(base + '/api/estimates/' + sample.id)).status(), 200, 'cancelled delete keeps the estimate')
    assert.equal(await focused(page), `More actions for ${sample.title}`, 'focus returns to the button after the dialog')
  })
  for (const lang of ['en', 'ja']) {
    await test(`row "…" menu on a 375 px phone: 44 px targets, the menu stays on screen [${lang}]`, async () => {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
      const p = await ctx.newPage()
      await p.addInitScript((l) => localStorage.setItem('lang', l), lang)
      await p.goto(base + '/')
      const name = lang === 'ja' ? `「${sample.title}」のその他の操作` : `More actions for ${sample.title}`
      const button = p.getByRole('button', { name, exact: true })
      await button.waitFor()
      // The button sits at the end of the table's scroll area; tap it there.
      await button.scrollIntoViewIfNeeded()
      const target = await button.boundingBox()
      assert.ok(target.width >= 44 && target.height >= 44, JSON.stringify(target))
      const edit = await p.locator('tr', { has: button }).getByRole('button', { name: lang === 'ja' ? '編集' : 'Edit', exact: true }).boundingBox()
      assert.ok(edit.height >= 44, JSON.stringify(edit))
      await button.tap()
      const menu = p.getByRole('menu')
      await menu.waitFor()
      const box = await menu.boundingBox()
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 375 && box.y + box.height <= 812, 'menu on screen ' + JSON.stringify(box))
      for (const item of await p.getByRole('menuitem').all()) {
        const b = await item.boundingBox()
        assert.ok(b.height >= 44, 'menu item ' + JSON.stringify(b))
      }
      // Not clipped: the top-most element at the menu's centre is part of the menu.
      const inside = await menu.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
      assert.ok(inside, 'menu is drawn above the table, not clipped')
      // prefers-reduced-motion: the open animation does not run.
      const duration = await menu.evaluate((el) => parseFloat(getComputedStyle(el).animationDuration) * 1000)
      assert.ok(duration <= 0.01, 'animation ' + duration + ' ms')
      const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      a11y.push({ page: 'list with a row menu open (375 px)', lang, violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })) })) })
      assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}): ${v.help} ${JSON.stringify(v.nodes.map((n) => [n.target.join(' '), n.failureSummary]))}`), [])
      await ctx.close()
    })
    await test(`accessibility (axe, WCAG 2.1 AA): list with a row menu open, Delete focused [${lang}]`, async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const p = await ctx.newPage()
      await p.addInitScript((l) => localStorage.setItem('lang', l), lang)
      await p.goto(base + '/')
      const button = p.getByRole('button', { name: lang === 'ja' ? `「${sample.title}」のその他の操作` : `More actions for ${sample.title}`, exact: true })
      await button.focus()
      await p.keyboard.press('ArrowUp')
      await p.getByRole('menu').waitFor()
      await p.waitForTimeout(300) // let the 120 ms open animation finish
      const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      a11y.push({ page: 'list with a row menu open', lang, violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })) })) })
      assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}): ${v.help} ${JSON.stringify(v.nodes.map((n) => [n.target.join(' '), n.failureSummary]))}`), [])
      await ctx.close()
    })
  }
  await test('keyboard only: switch language and create an estimate', async () => {
    await page.evaluate(() => localStorage.setItem('lang', 'en'))
    await page.goto(base + '/estimates/new')
    await page.waitForLoadState('networkidle')
    const order = []
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab')
      order.push(await page.evaluate(() => document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '').trim()))
    }
    assert.deepEqual(order.slice(0, 3), ['Estimate Manager', 'EN', '日本語'], JSON.stringify(order))
    // Focus is on the 4th stop; go back to 日本語 and switch with Space.
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Space')
    await page.getByRole('heading', { name: '見積書新規作成' }).waitFor()
    // Back to EN with Enter.
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Enter')
    await page.getByRole('heading', { name: 'New estimate' }).waitFor()
    await page.getByLabel('Project name').focus()
    await page.keyboard.type('Keyboard estimate')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Keyboard Co.')
    await page.getByLabel('Line 1 item').focus()
    await page.keyboard.type('Consulting')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Control+A')
    await page.keyboard.type('2')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Control+A')
    await page.keyboard.type('15000')
    await page.keyboard.press('Enter') // submits the form
    await page.waitForURL(base + '/')
    await page.getByText('Keyboard estimate').waitFor()
    // English new estimates start in CAD with 5% GST: 2 x 15,000 = 30,000 + 1,500.
    await page.getByText('CA$31,500').first().waitFor()
  })

  await test('focus is visible on buttons, links and inputs', async () => {
    await page.evaluate(() => localStorage.setItem('lang', 'en'))
    await page.goto(base + '/estimates/new')
    await page.waitForLoadState('networkidle')
    const seen = []
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      seen.push(await page.evaluate(() => {
        const el = document.activeElement
        const s = getComputedStyle(el)
        return { tag: el.tagName, text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30), outline: s.outlineStyle, width: s.outlineWidth, shadow: s.boxShadow }
      }))
    }
    const hidden = seen.filter((s) => (s.outline === 'none' || s.width === '0px') && s.shadow === 'none')
    assert.deepEqual(hidden, [], JSON.stringify(seen))
  })

  await test('performance with 300 estimates (API p95 and first render)', async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ description: `Work ${i}`, quantity: 2, unit_price: 10000 }))
    // 20 at a time: hundreds of simultaneous sockets overflow the Windows listen backlog.
    for (let start = 0; start < 300; start += 20) {
      await Promise.all(Array.from({ length: 20 }, (_, j) => create({ title: `Load ${start + j}`, client_name: `Client ${(start + j) % 20}`, tax_rate: 10, items })))
    }
    const list = []
    const search = []
    for (let i = 0; i < 30; i++) {
      let t = Date.now()
      const res = await api.get(base + '/api/estimates')
      assert.equal(res.status(), 200)
      list.push(Date.now() - t)
      t = Date.now()
      await api.get(base + '/api/estimates?client_name=Client%201&status=draft')
      search.push(Date.now() - t)
    }
    const render = []
    for (let i = 0; i < 5; i++) {
      const t = Date.now()
      await page.goto(base + '/')
      await page.getByText('Load 299').waitFor()
      render.push(Date.now() - t)
    }
    const rows = (await (await api.get(base + '/api/estimates')).json()).length
    Object.assign(metrics, {
      estimates: rows,
      listApiMs: { p50: percentile(list, 50), p95: percentile(list, 95), max: Math.max(...list) },
      searchApiMs: { p50: percentile(search, 50), p95: percentile(search, 95) },
      listPageRenderMs: { p50: percentile(render, 50), max: Math.max(...render) },
    })
    console.log('metrics', JSON.stringify(metrics))
    assert.ok(rows >= 300)
    assert.ok(metrics.listApiMs.p95 < 500, `list API p95 ${metrics.listApiMs.p95} ms`)
    assert.ok(metrics.listPageRenderMs.max < 3000, `list render ${metrics.listPageRenderMs.max} ms`)
  })

  await test('300+ estimates: 20 rows a page, pages and column sort match the API', async () => {
    await page.goto(base + '/')
    await page.getByText('Load 299').waitFor()
    assert.equal(await page.locator('table tbody tr').count(), 20)
    const head = await api.get(base + '/api/estimates?page=1&per_page=20')
    const total = Number(head.headers()['x-total-count'])
    assert.ok(total >= 300, `total ${total}`)
    const pager = page.locator('nav.pager')
    assert.ok((await pager.locator('.pager-count').innerText()).includes(String(total)))
    // Newest first, 20 a page: page 2 is the batch saved just before the last one.
    let t = Date.now()
    await pager.locator('.pager-buttons button').last().click()
    await page.getByText('Load 279', { exact: true }).waitFor()
    metrics.pageChangeMs = Date.now() - t
    const titles = await page.locator('table tbody tr .title-link').allInnerTexts()
    assert.equal(titles.length, 20)
    assert.ok(titles.every((x) => /^Load 2[67]\d$/.test(x)), titles.join(', '))
    // Sorting by total starts again on page 1, largest first, same order as the API.
    t = Date.now()
    await page.locator('thead th').nth(2).locator('button').click()
    await page.waitForFunction(() => document.querySelector('thead th:nth-child(3)')?.getAttribute('aria-sort') === 'descending')
    const expected = await (await api.get(base + '/api/estimates?sort=total&order=desc&page=1&per_page=20')).json()
    await page.locator('table tbody tr .title-link').first().filter({ hasText: expected[0].title }).waitFor()
    metrics.sortMs = Date.now() - t
    assert.deepEqual(
      await page.locator('table tbody tr .title-link').allInnerTexts(),
      expected.map((r) => r.title),
    )
  })

  await test('50 simultaneous saves all succeed with consistent totals', async () => {
    const before = (await (await api.get(base + '/api/estimates')).json()).length
    const started = Date.now()
    const responses = await Promise.all(Array.from({ length: 50 }, (_, i) =>
      api.post(base + '/api/estimates', { data: { title: `Burst ${i}`, client_name: 'Burst Co.', tax_rate: 8, items: [{ description: 'Unit', quantity: i + 1, unit_price: 1000 }] } })))
    metrics.burst50Ms = Date.now() - started
    assert.deepEqual([...new Set(responses.map((r) => r.status()))], [201])
    const all = await (await api.get(base + '/api/estimates?client_name=Burst%20Co.')).json()
    assert.equal(all.length, 50)
    assert.equal((await (await api.get(base + '/api/estimates')).json()).length, before + 50)
    for (const row of all) {
      const n = Number(row.title.split(' ')[1]) + 1
      assert.equal(row.total_amount, n * 1000 + Math.round(n * 1000 * 0.08), row.title)
    }
  })

  // The list page's hero demo: a sample email types itself, then the drafted rows and total appear.
  const heroInContext = async (reducedMotion, viewport = { width: 1280, height: 900 }) => {
    const ctx = await browser.newContext({ viewport, reducedMotion })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => pageErrors.push(e.message))
    await p.addInitScript(() => {
      window.__shifts = []
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__shifts.push({ value: e.value, input: e.hadRecentInput })
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await p.goto(base + '/')
    await p.getByTestId('hero-demo').waitFor()
    return { ctx, p }
  }
  await test('hero demo: the email types, rows then total appear, each fade within 300 ms, the card keeps its height', async () => {
    const { ctx, p } = await heroInContext('no-preference')
    const before = await p.locator('.hero-card').boundingBox()
    await p.waitForTimeout(400)
    const typing = Number(await p.getByTestId('hero-demo').getAttribute('data-typed'))
    const rowFade = await p.locator('[data-testid="hero-demo-row"]').first().evaluate((el) =>
      getComputedStyle(el).transitionDuration.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000)),
    )
    await p.locator('[data-testid="hero-demo-total"].is-shown').waitFor({ timeout: 8000 })
    await p.waitForTimeout(400)
    const after = await p.locator('.hero-card').boundingBox()
    const end = await p.evaluate(() => ({
      opacity: [...document.querySelectorAll('[data-testid="hero-demo-row"], [data-testid="hero-demo-total"]')].map((el) => getComputedStyle(el).opacity),
      demoRight: document.querySelector('.hero-demo').getBoundingClientRect().left > document.querySelector('.hero-title').getBoundingClientRect().right,
      shifts: window.__shifts.filter((s) => !s.input).reduce((sum, s) => sum + s.value, 0),
    }))
    metrics.heroDemo = { typedAt400ms: typing, rowFade, heightBefore: before.height, heightAfter: after.height, shifts: end.shifts }
    assert.ok(typing > 0, 'typing had started')
    assert.ok(rowFade.every((ms) => ms <= 300), rowFade.join())
    assert.equal(after.height, before.height, 'the hero kept its height while the demo played')
    assert.ok(end.opacity.every((o) => o === '1'), end.opacity.join())
    assert.ok(end.demoRight, 'the demo sits to the right of the copy on desktop')
    assert.ok(end.shifts < 0.01, `layout shift without input: ${end.shifts}`)
    await ctx.close()
  })
  await test('hero demo with reduced motion on a 375 px phone: finished at once, below the call to action', async () => {
    const { ctx, p } = await heroInContext('reduce', { width: 375, height: 812 })
    const now = await p.evaluate(() => ({
      caret: document.querySelectorAll('.hero-demo-caret').length,
      shown: [...document.querySelectorAll('[data-testid="hero-demo-row"]')].every((el) => el.classList.contains('is-shown')),
      total: document.querySelector('[data-testid="hero-demo-total"]').classList.contains('is-shown'),
      below: document.querySelector('.hero-demo').getBoundingClientRect().top >= document.querySelector('.hero-cta').getBoundingClientRect().bottom,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }))
    assert.equal(now.caret, 0)
    assert.ok(now.shown && now.total, 'all rows and the total are there from the first frame')
    assert.ok(now.below, 'the demo follows the call to action on a phone')
    assert.equal(now.overflow, false, 'no horizontal scroll')
    await ctx.close()
  })

  // Motion when an AI draft lands (rows fade up, totals count up), and its reduced-motion opposite.
  const draftInContext = async (reducedMotion, delayDraftMs = 0) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => pageErrors.push(e.message))
    if (delayDraftMs) {
      await p.route('**/api/estimates/draft', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, delayDraftMs))
        await route.continue()
      })
    }
    await p.addInitScript(() => {
      window.__shifts = []
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__shifts.push({ value: e.value, input: e.hadRecentInput })
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await p.goto(base + '/estimates/new')
    await p.locator('.ai-badge').waitFor()
    await p.getByRole('button', { name: 'Example: English request' }).click()
    return { ctx, p }
  }
  // The row's own last cell (rolling digits live in a shadow root; its plain text is in the light DOM).
  const totalText = (p) => p.locator('.summary-row.total > span').last().textContent()

  await test('AI draft motion: rows fade up in order, totals count up, all within 300 ms, no layout shift', async () => {
    const { ctx, p } = await draftInContext('no-preference')
    await p.getByRole('button', { name: 'Draft line items', exact: true }).click()
    await p.locator('.ai-result').waitFor()
    const timing = await p.evaluate(() =>
      [...document.querySelectorAll('.items-table tbody tr')].map((row) =>
        row.getAnimations().map((a) => {
          const t = a.effect.getTiming()
          return { delay: Number(t.delay), duration: Number(t.duration) }
        }),
      ),
    )
    const early = await totalText(p)
    await p.waitForTimeout(600)
    const final = await totalText(p)
    const after = await p.evaluate(() => ({
      running: [...document.querySelectorAll('.items-table tbody tr')].flatMap((r) => r.getAnimations()).filter((a) => a.playState === 'running').length,
      opacity: [...document.querySelectorAll('.items-table tbody tr')].map((r) => getComputedStyle(r).opacity),
      shifts: window.__shifts.filter((s) => !s.input).reduce((sum, s) => sum + s.value, 0),
    }))
    metrics.draftMotion = { rows: timing.length, timing, early, final, shiftsWithoutInput: after.shifts }
    assert.ok(timing.length >= 5, `rows: ${timing.length}`)
    assert.ok(timing.every((list) => list.length >= 1), 'every drafted row animates')
    const delays = timing.map((list) => list[0].delay)
    for (let i = 1; i < delays.length; i++) assert.ok(delays[i] > delays[i - 1], `staggered: ${delays}`)
    for (const list of timing) for (const t of list) assert.ok(t.delay + t.duration <= 300, JSON.stringify(t))
    assert.notEqual(early, final, 'the total was still counting right after the draft')
    assert.equal(after.running, 0)
    assert.ok(after.opacity.every((o) => o === '1'), after.opacity.join())
    assert.ok(after.shifts < 0.01, `layout shift without input: ${after.shifts}`)
    await ctx.close()
  })

  await test('prefers-reduced-motion: drafted rows and final totals appear at once, no animation', async () => {
    const { ctx, p } = await draftInContext('reduce')
    await p.getByRole('button', { name: 'Draft line items', exact: true }).click()
    await p.locator('.ai-result').waitFor()
    const now = await p.evaluate(() => ({
      animations: [...document.querySelectorAll('.items-table tbody tr')].flatMap((r) => r.getAnimations()).length,
      opacity: [...document.querySelectorAll('.items-table tbody tr')].map((r) => getComputedStyle(r).opacity),
    }))
    const first = await totalText(p)
    await p.waitForTimeout(400)
    assert.equal(now.animations, 0)
    assert.ok(now.opacity.every((o) => o === '1'))
    assert.equal(await totalText(p), first, 'the total did not change after the first frame')
    assert.match(first, /CA\$[1-9]/)
    await ctx.close()
  })

  // Where each drafted row came from: highlight motion, layout stability and accessibility.
  const transitionMs = (p, selector) =>
    p.locator(selector).first().evaluate((el) =>
      getComputedStyle(el).transitionDuration.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000)),
    )
  await test('AI draft sources: highlight fades within 300 ms, the page keeps its layout, hover moves nothing', async () => {
    const { ctx, p } = await draftInContext('no-preference')
    const heroBefore = await p.locator('.ai-hero').boundingBox()
    const formBefore = await p.locator('.card').first().boundingBox()
    await p.getByRole('button', { name: 'Draft line items', exact: true }).click()
    await p.locator('.ai-source').waitFor()
    await p.waitForTimeout(400)
    const heroAfter = await p.locator('.ai-hero').boundingBox()
    const formAfter = await p.locator('.card').first().boundingBox()
    const shiftsBeforeHover = await p.evaluate(() => window.__shifts.reduce((sum, s) => sum + s.value, 0))
    const rows = p.locator('li.ai-source-item')
    for (let i = 0; i < (await rows.count()); i++) await rows.nth(i).hover()
    for (const mark of await p.locator('mark.ai-mark').all()) await mark.hover()
    await p.waitForTimeout(300)
    const hoverShifts = (await p.evaluate(() => window.__shifts.reduce((sum, s) => sum + s.value, 0))) - shiftsBeforeHover
    const durations = [...(await transitionMs(p, 'mark.ai-mark')), ...(await transitionMs(p, 'li.ai-source-item'))]
    metrics.draftSources = { heroBefore: heroBefore.height, heroAfter: heroAfter.height, formTopBefore: formBefore.y, formTopAfter: formAfter.y, hoverShifts, durations }
    assert.equal(Math.round(heroAfter.height), Math.round(heroBefore.height), 'the AI panel keeps its height')
    assert.equal(Math.round(formAfter.y), Math.round(formBefore.y), 'the form below does not move')
    assert.equal(hoverShifts, 0, `layout shift while hovering: ${hoverShifts}`)
    assert.ok(durations.every((d) => d > 0 && d <= 300), JSON.stringify(durations))
    await ctx.close()
  })

  await test('AI draft sources with reduced motion: highlights change at once', async () => {
    const { ctx, p } = await draftInContext('reduce')
    await p.getByRole('button', { name: 'Draft line items', exact: true }).click()
    await p.locator('.ai-source').waitFor()
    const durations = [...(await transitionMs(p, 'mark.ai-mark')), ...(await transitionMs(p, 'li.ai-source-item'))]
    assert.ok(durations.every((d) => d <= 0.01), JSON.stringify(durations))
    await ctx.close()
  })

  for (const lang of ['en', 'ja']) {
    await test(`accessibility (axe, WCAG 2.1 AA): AI draft sources with a row highlighted [${lang}]`, async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const p = await ctx.newPage()
      await p.addInitScript((l) => localStorage.setItem('lang', l), lang)
      await p.goto(base + '/estimates/new')
      await p.locator('.ai-badge').waitFor()
      await p.locator('.ai-samples .chip').first().click()
      await p.locator('.ai-actions .btn-accent').click()
      await p.locator('.ai-source').waitFor()
      await p.locator('li.ai-source-item').first().focus()
      await p.locator('mark.ai-mark.is-active').first().waitFor()
      await p.waitForTimeout(400) // let the 150 ms highlight transition finish
      const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      a11y.push({ page: 'AI draft sources', lang, violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })) })) })
      assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}): ${v.help} ${JSON.stringify(v.nodes.map((n) => [n.target.join(' '), n.failureSummary]))}`), [])
      await ctx.close()
    })
  }

  // Deep link (?sample=<slug>): drafted on load with no input, so every layout shift counts.
  const shiftsOn = async (url) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => pageErrors.push(e.message))
    await p.addInitScript(() => {
      window.__shifts = []
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__shifts.push(e.value)
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await p.goto(base + url)
    return { ctx, p, total: () => p.evaluate(() => window.__shifts.reduce((sum, v) => sum + v, 0)) }
  }
  for (const [lang, query] of [['en', '?sample=english-request'], ['ja', '?sample=inquiry-email&lang=ja']]) {
    await test(`deep link ${query}: focus on the result heading, no added layout shift, axe 0 [${lang}]`, async () => {
      // The same page without the sample (Japanese from the server too since ?lang=ja is rewritten).
      // Measure that alone first, so the check is on what the deep link adds.
      const plain = await shiftsOn('/estimates/new' + (lang === 'ja' ? '?lang=ja' : ''))
      await plain.p.locator('.ai-badge').waitFor()
      await plain.p.waitForTimeout(700)
      const baseline = await plain.total()
      await plain.ctx.close()
      const { ctx, p, total } = await shiftsOn('/estimates/new' + query)
      await p.locator('.ai-result').waitFor()
      await p.waitForTimeout(700) // row animation and total count-up finish
      const state = await p.evaluate(() => ({
        focused: document.activeElement?.className,
        inViewport: document.activeElement.getBoundingClientRect().top >= 0,
        status: document.querySelector('.ai-result')?.getAttribute('role'),
        lang: document.documentElement.lang,
      }))
      state.shifts = await total()
      state.baseline = baseline
      metrics['deepLink_' + lang] = state
      assert.equal(state.focused, 'ai-result-title')
      assert.ok(state.inViewport)
      assert.equal(state.status, 'status', 'the draft is announced by the live region')
      assert.equal(state.lang, lang)
      // Both languages are prerendered in their own language, so there is no switch after load.
      // Japanese text uses the device's own fonts (no Japanese web font), so nothing is repainted
      // when a font arrives; only the Latin web font swaps in, as on the English page.
      assert.ok(state.shifts < 0.01, `layout shift: ${state.shifts}`)
      assert.ok(state.shifts - baseline < 0.01, `layout shift added by the deep link: ${state.shifts} vs ${baseline} without it`)
      const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      a11y.push({ page: 'deep link ' + query, lang, violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })) })) })
      assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}): ${v.help} ${JSON.stringify(v.nodes.map((n) => [n.target.join(' '), n.failureSummary]))}`), [])
      await ctx.close()
    })
  }

  // ?lang=ja pages are rendered in Japanese on the server, so on a phone nothing moves when the
  // page loads (before, the English HTML switched to Japanese after load: CLS up to 0.11).
  await test('?lang=ja on a 375 px phone: Japanese from the first paint, layout shift < 0.01, axe 0', async () => {
    const id = (await (await fetch(base + '/api/estimates')).json())[0].id
    const shifts = {}
    for (const url of ['/?lang=ja', '/estimates/new?lang=ja', `/estimates/${id}?lang=ja`]) {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
      const p = await ctx.newPage()
      p.on('pageerror', (e) => pageErrors.push(e.message))
      await p.addInitScript(() => {
        window.__shifts = []
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) window.__shifts.push(e.value)
        }).observe({ type: 'layout-shift', buffered: true })
      })
      const response = await p.goto(base + url)
      assert.match(await response.text(), /<html lang="ja"/, url)
      if (url.startsWith('/?')) await p.locator('table tbody tr, .estimate-card').first().waitFor()
      if (url.includes('/new')) await p.locator('.ai-badge').waitFor()
      if (url.includes(`/${id}`)) await p.locator('.estimate-preview').waitFor()
      await p.waitForTimeout(700)
      shifts[url.replace(String(id), '<id>')] = await p.evaluate(() => window.__shifts.reduce((sum, v) => sum + v, 0))
      assert.equal(await p.locator('html').getAttribute('lang'), 'ja', url)
      const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      a11y.push({ page: '375 px ' + url.replace(String(id), '<id>'), lang: 'ja', violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help })) })
      assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}): ${v.help}`), [], url)
      await ctx.close()
    }
    metrics.langJaShifts375 = shifts
    for (const [url, value] of Object.entries(shifts)) assert.ok(value < 0.01, `${url}: layout shift ${value}`)
  })

  await test('accessibility (axe, WCAG 2.1 AA): new form while drafting [en]', async () => {
    const { ctx, p } = await draftInContext('no-preference', 3000)
    await p.getByRole('button', { name: 'Draft line items', exact: true }).click()
    await p.locator('.ai-drafting').waitFor()
    assert.equal(await p.locator('.ai-hero').getAttribute('aria-busy'), 'true')
    const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    a11y.push({ page: 'new form while drafting', lang: 'en', violations: violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help })) })
    assert.deepEqual(violations.map((v) => `${v.id} (${v.impact}): ${v.help}`), [])
    await p.locator('.ai-result').waitFor()
    await ctx.close()
  })

  await test('no uncaught browser errors', async () => {
    assert.deepEqual(pageErrors, [])
  })

  fs.writeFileSync(
    path.join(out, 'quality-results.json'),
    JSON.stringify({ date: new Date().toISOString(), browser: browser.version(), results, metrics, a11y }, null, 2),
  )
  const failed = results.filter((r) => !r.pass).length
  console.log(`${results.length - failed}/${results.length} quality checks passed`)
  if (failed) process.exitCode = 1
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => browser && browser.close())
