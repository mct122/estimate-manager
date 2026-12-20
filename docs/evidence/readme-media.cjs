// Captures the README screenshots and the "email in, line items out" demo (WebP and GIF)
// from a local production build seeded with the fictional sample estimates.
//   cd src && npm run build
//   VERCEL=1 AI_DEMO_MODE=1 npx next start -p 3199        (temp DB + samples)
//   MEDIA_BASE_URL=http://127.0.0.1:3199 node ../docs/evidence/readme-media.cjs
// The demo needs ffmpeg (with libwebp) on PATH. Only loopback URLs are accepted, because the
// script deletes one sample estimate so every English screen shows English data.
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(__dirname, '../../src/node_modules/playwright'))

const base = (process.env.MEDIA_BASE_URL || 'http://127.0.0.1:3199').replace(/\/$/, '')
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw new Error('Use a local app URL')
const shots = path.join(__dirname, '../screenshots')
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  // Keep the English screens English: drop the one Japanese sample estimate.
  const rows = await (await fetch(base + '/api/estimates')).json()
  for (const row of rows.filter((r) => /[぀-ヿ一-鿿]/.test(r.title))) {
    await fetch(base + '/api/estimates/' + row.id, { method: 'DELETE' })
  }
  const browser = await chromium.launch({ channel })

  // Stills at 2x for sharp README images.
  const still = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })
  await still.goto(base + '/')
  await still.locator('table tbody tr').first().waitFor()
  await still.locator('.summary-card').first().waitFor()
  await still.locator('[data-testid="hero-demo-total"].is-shown').waitFor({ timeout: 15000 }) // the hero demo has finished
  await pause(400)
  await still.screenshot({ path: path.join(shots, 'desktop-list.png') })
  await still.screenshot({ path: path.join(shots, 'i18n-list-en.png') })
  await still.getByRole('button', { name: '日本語' }).click()
  await still.getByRole('heading', { name: '見積書一覧' }).waitFor()
  await still.locator('[data-testid="hero-demo-total"].is-shown').waitFor({ timeout: 15000 })
  await pause(400)
  await still.screenshot({ path: path.join(shots, 'i18n-list-ja.png') })
  await still.getByRole('button', { name: 'EN', exact: true }).click()

  const first = (await (await fetch(base + '/api/estimates')).json())[0]
  await still.goto(base + '/estimates/' + first.id)
  await still.locator('.estimate-preview').waitFor()
  await still.screenshot({ path: path.join(shots, 'desktop-preview.png'), fullPage: true })

  // The printed quote: print media at A4 width (210 mm = 794 CSS px) and 2x, so the README
  // shows what the paper looks like without a physical printer.
  // The README sample is Canadian: the newest CAD estimate (E-commerce site, GST 5%, Net 30).
  const cad = (await (await fetch(base + '/api/estimates?currency=CAD')).json())[0]
  const paper = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 })
  await paper.goto(base + '/estimates/' + cad.id)
  await paper.locator('.estimate-preview').waitFor()
  await paper.emulateMedia({ media: 'print' })
  await paper.addStyleTag({ content: 'body{padding:20mm !important;background:#fff}' }) // the @page margin
  await paper.screenshot({ path: path.join(shots, 'print-estimate.png'), fullPage: true })
  await paper.close()

  await still.goto(base + '/estimates/new')
  await still.getByRole('button', { name: 'Example: English request' }).click()
  await still.getByRole('button', { name: 'Draft line items', exact: true }).click()
  await still.locator('.ai-result').waitFor()
  await pause(500) // let the rows' fade-in (300 ms) finish
  await still.screenshot({ path: path.join(shots, 'ai-draft.png'), fullPage: true })
  // Where each row came from: hover a row so its phrases light up in the email.
  await still.locator('li.ai-source-item').filter({ hasText: 'Payment integration' }).hover()
  await pause(300)
  await still.locator('.ai-hero').screenshot({ path: path.join(shots, 'ai-sources.png') })
  await still.close()

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true })
  await mobile.goto(base + '/estimates/new')
  await mobile.getByRole('button', { name: 'Example: English request' }).click()
  await mobile.getByRole('button', { name: 'Draft line items', exact: true }).click()
  await mobile.locator('.ai-result').waitFor()
  await pause(500)
  await mobile.locator('.items-table, table').first().scrollIntoViewIfNeeded()
  await mobile.screenshot({ path: path.join(shots, 'mobile-form.png') })
  await mobile.close()

  // The README demo (demo.webp, and ai-draft.gif): the list page, where the hero demo types a
  // client email into line items -> "Draft from an email" -> the sample request -> draft ->
  // sources linked to rows -> filled rows and total.
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'em-video-'))
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 750 }, recordVideo: { dir: videoDir, size: { width: 1200, height: 750 } } })
  const page = await ctx.newPage()
  const ctxStart = Date.now()
  await page.goto(base + '/')
  await page.getByTestId('hero-demo').waitFor()
  const recordStart = Date.now()
  await page.locator('[data-testid="hero-demo-total"].is-shown').waitFor({ timeout: 15000 })
  await pause(1500)
  await page.getByRole('link', { name: 'Draft from an email' }).click()
  await page.getByRole('button', { name: 'Example: English request' }).waitFor()
  await page.locator('.ai-badge').waitFor()
  await pause(700)
  await page.getByRole('button', { name: 'Example: English request' }).click()
  await pause(1000)
  await page.getByRole('button', { name: 'Draft line items', exact: true }).click()
  await page.locator('.ai-result').waitFor()
  await pause(900)
  // Show where rows came from: a row lights up its phrases, a phrase lights up its row.
  await page.locator('li.ai-source-item').filter({ hasText: 'Payment integration' }).hover()
  await pause(1300)
  await page.locator('mark.ai-mark').filter({ hasText: '8 pages' }).hover()
  await pause(1300)
  await page.mouse.move(5, 5)
  // End on the drafted rows and the total.
  await page.evaluate(() => window.scrollTo({ top: document.querySelector('.items-table').getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' }))
  await pause(1800)
  const trimStart = Math.max(0, (recordStart - ctxStart) / 1000)
  const video = page.video()
  await ctx.close()
  const webm = await video.path()
  const gif = path.join(shots, 'ai-draft.gif')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', trimStart.toFixed(2), '-i', webm, '-vf',
    'fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    gif])
  // The README shows the animated WebP: 1200x750, sped up 1.4x, 5 frames a second.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', trimStart.toFixed(2), '-i', webm, '-vf',
    'setpts=PTS/1.4,fps=5,scale=1200:750:flags=lanczos', '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '65',
    '-loop', '0', '-compression_level', '6', path.join(shots, 'demo.webp')])
  await browser.close()
  console.log('Wrote', fs.readdirSync(shots).filter((f) => /\.(png|gif|webp)$/.test(f)).join(', '))
  console.log('GIF bytes', fs.statSync(gif).size)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
