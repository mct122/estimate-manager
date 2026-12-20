# Test Report

Estimate Manager · run on 2026-12-20 (UTC; latest run: section 30) · plan: [test plan](test-plan.md)

## 1. Summary

| Level | Result |
| --- | --- |
| Unit + integration (`npm run test:coverage`) | **480 / 480 passed** in 104 suites, 0 skipped. Line coverage **98.84%** (branch 93.81%, functions 97.00%) across `lib/`, API routes, components and the list page (latest run, section 30) |
| System, Chrome 158 (`npm run test:browser`) | **71 / 71 passed**: 18 UI flows, 19 English/Japanese, currency, printed estimate, copy names, draft sources and the sample deep link, 33 quality (incl. the row "…" menu and the deep-linked draft), 1 restart |
| System, Edge 159 (`BROWSER_CHANNEL=msedge`) | **71 / 71 passed** (same checks) |
| Accessibility (axe-core 4.14, WCAG 2.1 A/AA) | **0 violations** on 4 screens × 2 languages plus the AI panel's drafting state and its source view, and the list with a row menu open (desktop and 375 px), and the deep-linked draft, both languages, in both browsers |
| Type check, production build, `npm audit` | passed; 0 known vulnerabilities |
| Deployed demo smoke test (read-only) | **8 / 8** after the final deploy (the first post-deploy run found defect 6, fixed; see section 6) |

Exit criteria in the plan are met for everything that runs before deployment.

## 2. Environment

Windows 11 Pro · Node.js 24.12.0 · npm 11.6.2 · Next.js 15.5.29 · React 19.3.1 · Playwright 1.62.1 · Chrome 158.0.8127.108 · Edge 159.0.4402.55 · axe-core 4.14.1 · jsdom 31.3.0 · Testing Library React 16.3.3. Every run used a new, empty SQLite database and fictional data only. No real Anthropic API call was made: live mode is tested with a fake SDK client or a closed local port.

Note: jsdom 31 declares Node ≥ 24.15; the component tests pass on 24.12 here, and CI uses the latest Node 24.

## 3. Results by suite

| Suite | Level | Tests | What it covers |
| --- | --- | --- | --- |
| `__tests__/api/estimates.test.ts` | Integration | 42 | CRUD routes with SQLite: totals and rounding, validation errors, search and filters, status, duplicate, delete |
| `__tests__/api/boundaries.test.ts` | Integration | 28 | boundary values: malformed IDs on every method, maximum-length titles, unsafe amounts, the largest safe integer total |
| `__tests__/api/repair.test.ts` | Integration | 11 | regressions: non-finite tax, `%` and `_` in search, malformed JSON, rollback on injected DB failures (create, edit, duplicate), cascade delete |
| `__tests__/api/ai-draft.test.ts` | Unit + integration | 41 | input checks, sanitising, demo drafter (both languages), Claude request shape with a fake client, error mapping, demo seed data, draft saved through the API |
| `__tests__/api/rate-limit.test.ts` | Unit + integration | 8 | rate limiter, client key, live-mode 429 with `Retry-After`, security header list |
| `__tests__/lib/i18n.test.ts` | Unit | 13 | dictionary parity, placeholders, no Japanese in English, yen format, scan for hard-coded Japanese in screens |
| `__tests__/components/language.test.tsx` | Unit (frontend) | 6 | language provider and toggle, saved choice, blocked storage |
| `__tests__/components/estimate-form.test.tsx` | Unit (frontend) | 11 | live totals, dash for invalid numbers, validation, single save on double click, PUT on edit, server and network errors, AI draft fill |
| `__tests__/components/pages.test.tsx` | Unit (frontend) | 12 | list page (filters, search, empty vs error, delete confirm, status change) and AI panel (modes, samples, language, errors) |
| `__tests__/components/row-actions-menu.test.tsx` | Unit (frontend) | 12 | the list row's "…" menu: button attributes, keyboard (open, arrows, Home/End, Esc, Tab), focus return, click outside, one menu open, Delete confirm, Duplicate, Japanese name, on-screen placement, busy state (added in section 23) |
| `__tests__/lib/sample-deeplink.test.ts` | Unit | 11 | `?sample=<slug>` and `?lang=` parsing: unique URL-safe slugs, known samples, case and spaces, unknown / empty / missing, next to `lang=ja`; one prerendered page per slug, the rewrite matching only exact known slugs, the Japanese rewrite listed first and the route that selects Japanese (added in section 24) |
| `__tests__/components/sample-deeplink.test.tsx` | Unit (frontend) | 18 | the deep link on the new-estimate form: the sample text in the server-rendered HTML and kept in the same box until the highlights arrive; the Japanese sample page rendered in Japanese on the server (header, panel, form, `<html lang="ja">`), drafting in Japanese with no switch and remembering Japanese; demo mode drafts once through the real draft route (EN, JA via `?lang=ja`, JA from the saved choice) with sources and focus on the result heading and no save; live modes (Claude, local model) and an unreadable mode only paste the text; unknown / empty / missing samples give the empty form; a failed draft shows the error (added in section 24) |
| `__tests__/scripts/draft-eval-score.test.ts` | Unit | 15 | the AI draft evaluation scorer: rows not in the email's language and two runs side by side (section 28); unit detection from brackets and text (EN/JA, kanji counters only after a number), keyword rules (word start, `a+b`), maximum matching of rows to expected items, quantity/price/unit scoring with the main-reading fallback, row classes (split, optional, excluded, unrequested), failed drafts, totals and the per-language table (added in section 27) |
| `__tests__/lib/draft-language.test.ts` | Unit | 14 | draft language: detection from the text with the UI fallback, the mismatch rule per language (unit labels ignored), one stricter retry for Claude and the local model, keep-and-flag when still wrong or when the retry fails, demo mode unchanged, client-name fallback only for an empty name, unit labels normalised before the check (added in section 28) |
| `__tests__/lib/client-name.test.ts` | Unit | 6 | client name from the request: labelled lines, Japanese and English legal forms, "様より", self-introductions (roles and ordinary words skipped), stand-alone signatures, and empty when nobody is named (added in section 28) |
| `__tests__/lib/units.test.ts` | Unit | 7 | unit labels: synonyms in both languages, non-units left alone, the app's labels per language (lump sum for one item), trailing-bracket rewrite, per-row quantity (added in section 28) |
| `docs/evidence/browser-check.cjs` | System | 16 | UI flows in a real browser incl. 320/375 px and A4 print |
| `docs/evidence/i18n-check.cjs` | System | 9 | default English, switching, persistence, input kept, messages, AI drafts |
| `docs/evidence/quality-check.cjs` | System | 18 | headers, XSS, SQL-like input, malformed input, 404s, axe × 8, keyboard-only flow, visible focus, performance, 50 parallel saves, page errors |
| restart check (`src/scripts/browser-test.cjs`) | System | 1 | list identical after stopping and restarting the server |

Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/) · [smoke](evidence/smoke-results.json).

## 4. Defects found and fixed

| # | Found by | Defect | Fix | Regression test |
| --- | --- | --- | --- | --- |
| 1 | axe-core (system) | Line-item table headers had 4.39:1 contrast (#6b7280 on #f3f4f6), below WCAG AA 4.5:1, on the new and edit forms | Header text #4b5563 (6.9:1) | axe checks on both forms, both languages |
| 2 | Visible-focus check (system) | Line-item inputs removed the focus outline and showed only a 1 px border change; other inputs had a 10%-opacity ring that was hard to see | 3 px focus ring at 35% opacity on all form inputs | `focus is visible on buttons, links and inputs` |
| 3 | Review of English mode | Server validation messages are Japanese, so English users could see Japanese after a rejected save | English mode shows a translated summary; Japanese mode keeps the detailed message | `keeps the input and explains a server error` |
| 4 | Review of limitations | No limit on live AI calls, so one visitor could run up the API bill | Per-client limit (default 10/min, `AI_RATE_LIMIT_PER_MINUTE`), 429 + `Retry-After` | `returns 429 with Retry-After after the limit` |
| 5 | Review of headers | No security headers; `X-Powered-By` exposed | `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, CSP `frame-ancestors 'none'`; powered-by header off | header checks (unit + system) |
| 6 | Deployed demo smoke test | English demo draft missed "5-page" and contact forms (2 rows only) | Page count accepts a hyphen; new contact-form rule (both languages) | `reads hyphenated page counts and contact forms` |

Also improved: the demo is seeded with English sample estimates (plus one Japanese one), matching the English default.

## 5. Performance (300+ estimates, local production build)

| Measure | Chrome run | Edge run |
| --- | --- | --- |
| `GET /api/estimates` p50 / p95 / max | 4 / 5 / 8 ms | 4 / 7 / 8 ms |
| Search + status filter p95 | 4 ms | 5 ms |
| List page, navigation until the last row is shown (p50 / max of 5) | 118 / 171 ms | 166 / 187 ms |
| 50 simultaneous saves (all 201, totals exact) | 176 ms | 229 ms |

Observation: firing **300 connections at the same instant** on this Windows machine had 68 refused by the operating system's listen queue; the server stayed up, returned no errors, and the other 232 saves succeeded. Batches of 20 and the 50-request burst show no failures. Real traffic for this app is far below this; it is noted, not fixed.

## 6. Deployed demo smoke test

`node docs/evidence/smoke-check.cjs` against https://estimate-manager-demo.vercel.app (read-only; the draft endpoint saves nothing):

- Before deploy: 5 / 8. Passed: sample estimates listed, AI in **demo mode** (no paid API), Japanese draft, clear 400/404 errors, list API p50 280 ms. Failing: English default page, English draft rows, security headers (features not yet deployed).
- After deploy (2026-12-14): 7 / 8. English page and security headers now pass. Home page 926 ms, list API p50 282 ms.
- **Defect 6 found here**: the English request "a 5-page corporate website with a contact form…" produced only 2 rows. The demo drafter did not read "5-page" (hyphen) and had no rule for contact forms. Fixed in `lib/demo-drafter.ts`; regression test `reads hyphenated page counts and contact forms`. Fix deployed and re-checked.

- After the fix was deployed (2026-12-14): **8 / 8**. Home page 932 ms, list API p50 279 ms.

## 7. Not tested / limitations

Safari and Firefox (Chromium browsers only), physical printers and OS print dialogs, multiple server instances (the rate limit counts per instance), authentication (out of scope), live Claude output quality (paid). `npm audit` reflects known advisories on the run date only.

## 8. Review round 1 (2026-12-14)

Changes after an external portfolio review, re-verified the same way:

- **Naming**: the app is about estimates, so `invoice` became `estimate` everywhere (API `/api/estimates`, pages `/estimates/...`, `EstimateForm`, tables `estimates` / `estimate_items`, file `estimates.db`). Existing local databases are migrated on first start (file and tables renamed in one transaction; tested in `legacy-migration.test.ts`), and old `/invoices/...` links redirect.
- **First screen**: the list page now leads with "Paste a client email" and a "Draft from an email" button, and the AI panel is open on the new-estimate form.
- **Layout defect found while taking the README screenshots**: at 1280 px the Delete buttons were cut off by the list's horizontal scroll. The page width is now 1200 px so every action is visible.
- **CI**: the system tests (Chrome) now run on every pull request, with the evidence kept as a build artifact.
- **Results**: 175 / 175 unit and integration tests, line coverage 97.8%; system tests 44 / 44 in Chrome.
## 9. Review round 2 (2026-12-14)

- **Currency (CAD and JPY)**: estimates have a `currency` column (`CHECK` JPY/CAD; older databases get it automatically, existing rows stay JPY). A new estimate starts in CAD with 5% GST in the English UI and in JPY with 10% in the Japanese UI; a picked currency and a typed tax rate are never overwritten. Updates without a currency keep the saved one; duplicates copy it. The AI draft prices in the chosen currency (live prompt names the currency and market; demo mode uses round sample rates, 1/100 of the yen table). Two of the five demo samples are now CAD. New tests: `currency.test.ts` (formatting, validation, save/update/duplicate, SQL constraint, migration, demo and fake-client drafts), plus form, list and browser checks.
- **Calmer list rows**: the project name links to the preview (no separate Preview button); Edit, Duplicate and Delete are quiet text buttons, and Delete turns red only on hover or focus (it still asks first). Tests check there is no solid red button per row.
- **Badge and CI**: the README badge said Chrome + Edge in CI while CI ran Chrome only. CI now runs the system tests twice, in Chrome and in Edge (matrix job), so the badge is true.
- **Results** (local, Windows 11): 190 / 190 unit and integration tests, line coverage 97.7% (branch 91.2%); system tests 45 / 45 in Chrome 158 and 45 / 45 in Edge 159 (16 UI, 10 English/Japanese and currency, 18 quality, 1 restart). Sections 1-8 describe the earlier run.

## 10. Review round 3 (2026-12-14)

- **Status shown once**: the list and the detail page showed the status twice (a select and a badge with the same word). Now one colored select shows and changes it; the printed estimate no longer shows an internal status (won/lost is not for the client).
- **Currency filter**: `GET /api/estimates?currency=CAD|JPY` (400 for anything else) and an "All currencies / CAD / JPY" select on the list.
- **BC PST**: `pst_rate` column (0-100, default 0, added automatically to older databases). CAD estimates can add PST as its own line; GST and PST are rounded separately, as printed. Updates without `pst_rate` keep the saved one; duplicates copy it. The form explains that PST covers goods and prewritten software and most services are exempt. One demo sample includes software licences with PST 7%.
- **Results** (local, Windows 11): 200 / 200 unit and integration tests, line coverage 97.7% (branch 91.4%); system tests 45 / 45 in Chrome and 45 / 45 in Edge (the CAD browser check now also covers PST and the currency filter).

## 11. Review round 4 (2026-12-14)

- **Pipeline summary above the list**: one card per currency with won this month, awaiting reply (sent) and win rate (won / (won + lost), shown as "—" until something is decided). Amounts include tax and are never added across currencies. `GET /api/estimates/summary` (optional `?currency=CAD|JPY`, 400 otherwise). The list's currency filter also narrows the summary; status and search do not.
- **Win date**: new `won_at` column, set when the status becomes won, kept if "won" is chosen again, cleared if the status changes back. Older databases get the column automatically and already-won estimates take their last update time. "This month" is the UTC calendar month.
- **Demo data**: three more fictional samples (a CAD win from last month, a CAD loss, a JPY win) so the summary shows a real mix: CAD 67% (2 of 3 decided), JPY 50% (1 of 2).
- **Tests**: `summary.test.ts` (win rate, month boundary, per-currency totals, won_at rules, filter, 400, migration backfill), two list-page component tests (layout, filter behaviour, failure hides only the summary, Japanese), and a browser check that the summary updates after a status change without a reload.
- **Results** (local, Windows 11): 210 / 210 unit and integration tests, line coverage 98.1% (branch 91.3%); system tests 46 / 46 in Chrome and 46 / 46 in Edge (17 UI, 10 English/Japanese and currency, 18 quality, 1 restart).

## 12. Review round 5 (2026-12-14)

- **Pages**: the list asks for 20 rows at a time and shows "Showing 21–40 of N" with Previous / Next. `GET /api/estimates` accepts `page` and `per_page` (1-100) and always returns the match count in `X-Total-Count`; without paging parameters it still returns the full array, so existing callers and scripts are unchanged. If a delete empties the last page, the list steps back to the new last page.
- **Sorting**: `sort=created|title|client|total` and `order=asc|desc`, built only from a whitelist (anything else is a 400). `id` is always the last sort key, so equal dates or totals never make rows repeat or vanish between pages (tested with dates repeated in threes). Total sorts within each currency. Clickable column headers with `aria-sort`; a new sort, filter or search returns to page 1. New index `estimates(created_at, id)` for the default order.
- **Tests**: `list-paging.test.ts` (parsing, whitelist and 400s, 45 rows paged with no repeats, client/title/total sorts, filtered counts), two list-page component tests (header sort with order flip, pager buttons and text, reset to page 1, step back after the last row of a page is deleted), and a browser check with 310 estimates (20 rows, page 2, Total sort matches the API). The list-failure browser check now intercepts the paged URL.
- **Results** (local, Windows 11): 223 / 223 unit and integration tests, line coverage 97.9% (branch 91.7%); system tests 47 / 47 in Chrome and 47 / 47 in Edge (17 UI, 10 English/Japanese and currency, 19 quality, 1 restart). With 310 estimates the list API p95 was 4 ms and the list page rendered in under 0.1 s.
- **Defect found while re-taking the screenshots**: in Japanese, the summary card broke "27,552 カナダドル" across two lines. The summary figures no longer wrap mid-amount; a figure moves to the next line as a whole when the card is narrow.

## 13. Review round 6 (2026-12-14)

- **Defect (from the review)**: API validation errors were Japanese strings ("titleは必須です", the `per_page` message, ...). In English mode the form hid them behind a generic "Could not save.", and API users got Japanese text.
- **Fix**: every error response is now `{ error, code }`. `error` is a plain English message for developers; `code` is one of 22 stable codes in `src/lib/api-errors.ts`. The shared validator and the list-query parser return codes, the routes send `errorBody(code)`, and the form shows `apiError.<code>` from the EN / 日本語 dictionary, so a server error now gives the specific reason in the page language. Unknown or missing codes fall back to the generic message. The AI draft endpoint keeps its language-aware message and adds a `code`.
- **Tests**: `error-codes.test.ts` (both translations for every code, fallback for unknown codes including `toString`, 14 bad requests across every route answer exactly `{ error: <English>, code }`, and a scan that no Japanese text is left in the API code), updated API and form tests, and a new browser check: an estimate is deleted while its edit form is open, Save gets a real 404, and the form says why in English, then in Japanese.
- **Results** (local, Windows 11): 240 / 240 unit and integration tests, line coverage 98.1% (branch 91.7%); system tests 48 / 48 in Chrome and 48 / 48 in Edge (17 UI, 11 English/Japanese and currency, 19 quality, 1 restart).

## 14. Review round 7 (2026-12-14)

- **Finding (from the review)**: code comments in the API routes, the estimate pages, the form and the oldest API test file were still Japanese, as were that test file's test names and assertion messages.
- **Fix**: all of them are now English. Japanese stays only where it is data or translation: the EN / 日本語 dictionaries, Japanese sample data and test input, the demo drafter's Japanese keywords, and quoted output examples inside comments (for example "1,234 円").
- **Tests**: the API scan now checks comments too, and a new check reads every comment in `src/` (.ts, .tsx, .css) and fails on Japanese outside a quoted example. Run against the previous code it finds 32 Japanese comments in three files; now it finds none.
- **Results** (local, Windows 11): 241 / 241 unit and integration tests, line coverage 98.3% (branch 91.7%). No runtime code changed, so the system tests run in CI (Chrome and Edge).

## 15. Review round 8 (2026-12-14)

- **Visual design ("Ink & Terracotta")**: the stock blue/red look is replaced by a token-based theme: deep navy ink for structure, one terracotta accent (white text 5.4:1) for the main action and focus rings, cool gray surfaces, tabular figures for money. All colors, radii, shadows and spacing are CSS variables in `src/app/globals.css`.
- **AI draft as the hero**: on the new-estimate page the AI panel is no longer an expander inside the form. It is an always-open panel at the top ("Paste a client email → draft line items"), with the email box and the Draft button on the left and "How it works" on the right, which becomes the points to confirm once a draft is applied. The list page banner uses the same accent call to action.
- **Old API name kept working**: `/api/invoices` and `/api/invoices/...` are rewrites to the estimate handlers (every method), with `Deprecation: true` and a `Link` to the new path. Old `/invoices/...` pages already redirected and old databases were already migrated (round 1).
- **Demo data**: creation dates are spread over the last seven weeks instead of all being today, the JPY Stripe sample's note no longer contradicts its 10% tax, and the recruiting landing page has realistic rows. A new test fails on "test"/"dummy" names, 0 or placeholder unit prices (under CA$100 / ¥10,000) and created-after-won dates.
- **README media**: screenshots (deviceScaleFactor 2) and a 4.9 s GIF of "paste a client email → line items filled" re-taken from a local production build in demo mode with the fictional sample data (`docs/evidence/readme-media.cjs`).
- **Defect found by the system tests**: the first version of the header logo put the letter "E" in the link text, so the keyboard check read "EEstimate Manager". The letter is now drawn by CSS inside an `aria-hidden` element.
- **Tests**: AI panel component test rewritten for the always-open hero; new tests for the alias rewrites and headers (`legacy-migration.test.ts`) and the sample data rules (`ai-draft.test.ts`); new browser check `legacy /api/invoices paths still work as aliases` (list and single estimate through the old path, Deprecation header, old page link redirects).
- **Results** (local, Windows 11): 243 / 243 unit and integration tests, line coverage 98.3% (branch 91.7%); system tests 49 / 49 in Chrome 158 and 49 / 49 in Edge 159 (18 UI, 11 English/Japanese and currency, 19 quality, 1 restart); axe 0 violations on 4 screens × 2 languages in both browsers. With 310 estimates the list API p95 was 14 ms (Chrome run) and 6 ms (Edge run); the list page rendered in at most 142 ms. Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

## 16. Review round 9 (2026-12-14): motion, local model, smarter demo, print design

- **Motion** ([Motion](https://motion.dev) 15.0.2, MIT, checked on the npm registry on 2026-12-14: peer dependencies `react`/`react-dom` `^18 || ^19`, both optional; this app uses React 19.3.1 and Next.js 15.5.29). When a draft lands the rows fade up in order (180 ms each, at most 120 ms of stagger, so everything settles within 300 ms; opacity and transform only) and the totals count up over 300 ms. While drafting, the AI panel shows a "Drafting line items…" state in the box the result will use (`aria-busy`, `role="status"`). With `prefers-reduced-motion: reduce` nothing animates and the final rows and totals appear at once; CSS also stops the pulse/shimmer loops. Bundle (from `next build`): `/estimates/new` and `/estimates/[id]/edit` first-load JS **119 → 124 kB** (+5 kB); the list stays 117 kB.
- **Layout shift fixed on the list page** (found by Lighthouse before the change: CLS **0.120**): the scrollbar appearing after the list loaded moved the whole page sideways, and the pipeline summary appearing pushed the list card down. Fixes: the page container is at least one window tall (so the scrollbar is present from the first paint and the footer stays below the fold), and a placeholder that reserves the summary's height while it loads. CLS is now **0** on the list.
- **Local free model** (`AI_PROVIDER=ollama`, OpenAI-compatible, default `http://localhost:11434/v1`, `qwen2.5:7b-instruct`, 600 s timeout): same schema and `sanitizeDraft` as the Claude path; `AI_DEMO_MODE=1` still wins. Measured once on 5 fictional emails: see [local-model-eval.md](local-model-eval.md).
- **Defect 7, found by that measurement**: with Node's built-in `fetch`, a CPU-only model that needs more than 300 s before its first token failed with `UND_ERR_HEADERS_TIMEOUT`, so the 600 s setting never applied (email 4 failed at 303.8 s in the first run). The provider now uses `node:http`, where only `OLLAMA_TIMEOUT_MS` ends the wait. Regression test: `waits past the first response byte instead of a fixed header timeout`.
- **Smarter demo draft**: the title is derived from the email ("E-commerce site with Stripe checkout", "コーポレートサイトリニューアル（お知らせ更新付き）", "Website maintenance", "Landing page design") and the points to confirm list only the gaps the email leaves open (deadline, budget or its amount, page count, payment fees, hosting, text/photos, data format, users and roles, maintenance period), followed by the demo notice. A Japanese deadline is not quoted in English notes.
- **Print design**: the A4 estimate has a title/reference header with one terracotta rule, the client and a "Total (tax included)" box side by side, ink table rules and zebra rows; colors are light fills and ink lines that stay readable in grayscale. README image `docs/screenshots/print-estimate.png` is rendered with print media at A4 width and 2×.
- **Feedback path**: "Send feedback (GitHub)" in the footer and the AI panel opens `.github/ISSUE_TEMPLATE/demo-feedback.yml` (role, what was tried, rows edited, would use it, free text; a visible note not to include personal or client information). No email address or third-party form.
- **Tests**: new `local-model.test.ts` (22: mode and config, request shape, sanitising, fenced JSON, HTTP/connection/timeout/invalid-JSON/schema errors, SSE parsing, a fake streaming HTTP server, closed port, late headers, timeout), new `demo-drafter.test.ts` (20: titles and points to confirm in EN and JA), `estimate-form.test.tsx` (18; +2: staggered row animation ≤ 300 ms with only opacity/transform and a count-up to the exact total; reduced motion shows the final state with no animation), `pages.test.tsx` (23; +3: local-model label, drafting state, feedback links). New system checks in `quality-check.cjs`: real-browser motion timing (Chrome: 7 rows, delays 0–120 ms, 180 ms each, total counted from CA$1,830 to CA$20,045, layout shift without input 0.0016), reduced motion (no animations, total final at once), and axe on the drafting state.
- **Results** (local, Windows 11): **290 / 290** unit and integration tests in 50 suites, line coverage **98.4%** (branch 92.6%, functions 95.9%); system tests **52 / 52** in Chrome 158 and **52 / 52** in Edge 159 (18 UI, 11 English/Japanese and currency, 22 quality, 1 restart); axe 0 violations. Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

### Lighthouse (13.8.0, desktop preset, local production build in demo mode)

Paired run: the old build (`origin/main`) and this branch served side by side and measured alternately, 3 times each, with `npx lighthouse@13.8.0 <url> --preset=desktop` on a quiet PC (about 10–20% CPU). All three runs per cell gave the same scores.

| Page | Performance before → after | CLS before → after | LCP before → after (median) | TBT | Accessibility |
| --- | --- | --- | --- | --- | --- |
| List `/` | 96 → **100** | 0.120 → **0** | 209 → 211 ms | 0 → 0 ms | 100 → 100 |
| New estimate `/estimates/new` | 100 → **100** | 0.0015 → 0.0015 | 221 → 226 ms | 0 → 0 ms | 100 → 100 |
| Estimate preview | 100 → **100** | 0.014 → 0.014 | 208 → 209 ms | 0 → 0 ms | 100 → 100 |

An earlier paired run while the PC was busy (70–80% CPU from a local model server used by another process) gave lower, noisier scores for both builds (median before → after: list 85 → 96, new estimate 77 → 83, preview 97 → 95), with the drop coming from Total Blocking Time; it is kept here only as a reminder that Lighthouse numbers on a shared laptop need a paired comparison.

## 17. Review round 10 (2026-12-14): Canadian printed estimate, terms, English docs

- **Printed estimate follows the estimate's currency**: how it worked before was kept (each estimate stores `currency`, `tax_rate`, `pst_rate`; the tax line reads "GST" for CAD and "Tax" / "消費税" for JPY). Extended, not rewritten: the A4 layout now has an **issuer block** (a fictional demo company, "Northshore Web Studio (demo)", a fictional street address and `hello@example.com`), **"Valid until"** next to the issue date, and **payment terms** under the client and project. Labels exist in English and Japanese, and the same estimate prints correctly in either language.
- **Terms per estimate**: new columns `valid_days` (1-365, default 30) and `payment_terms` (`due_on_receipt`, `net15`, `net30`, `net45`, `net60`, `month_end_next`), both with `CHECK` constraints and added automatically to older databases (existing JPY estimates get "end of the following month", CAD "Net 30"). The API returns `valid_until` (issue date + `valid_days`, UTC date as printed). New estimates default to Net 30 for CAD and end of the following month for JPY; the form's terms follow the currency until the user picks one. Updates that leave the fields out keep the saved values; duplicates copy them. Two new error codes (`valid_days_invalid`, `payment_terms_invalid`), so there are now 24.
- **Sample data**: "EC site with Stripe checkout" is now **"E-commerce site with Stripe checkout"** and is a CAD estimate with GST 5% (CA$12,050 + CA$603 = CA$12,653); it is the README print sample. `docs/screenshots/print-estimate.png` and the other README images were re-taken at 2× from a local production build with the fictional seed data (`docs/evidence/readme-media.cjs`, which now picks the newest CAD estimate for the print image).
- **Docs in English**: `docs/architecture.md` and `docs/adr/001-local-scope.md` are now English; the Japanese originals moved to `*.ja.md` (with `git mv`), each file links to the other language, and both READMEs link both versions. The architecture page (both languages) was then brought up to date with the code: AI draft modes and where each runs, local vs Vercel database location, the `/api/invoices` alias and the printed fields, with file paths. New [ADR 002](adr/002-public-demo-and-optional-ai.md) (EN + `.ja.md`) records the public Vercel demo and optional AI drafting and partly supersedes ADR 001, whose text is kept with a note.
- **Tests**: new `print-terms.test.ts` (12: valid-until across month/year ends and a leap year, defaults, accepted values, EN/JA labels for every term, fictional issuer, CAD GST and JPY consumption-tax totals with `valid_until`, custom terms kept on update and copied on duplicate, 400s with stable codes, `CHECK` constraints, migration) and `print-estimate.test.tsx` (7: the preview page for a CAD and a JPY estimate in English and Japanese, and the form's terms fields: follow the currency, sent on save, 1-365 validation in both languages, edit starts from saved terms); the form's save test now expects the two new fields. Two new browser checks in `i18n-check.cjs`: a CAD estimate created on the form and printed with issuer, valid until, Net 30, GST 5% (CA$4,250 + CA$213 = CA$4,463) in English and Japanese, and a JPY estimate with 14-day validity printed with consumption tax 10% (¥210,000 + ¥21,000 = ¥231,000) and "月末締め翌月末払い" / "End of the following month".
- **Results** (local, Windows 11): **309 / 309** unit and integration tests in 55 suites, line coverage **98.6%** (branch 92.9%, functions 95.9%); system tests **54 / 54** in Chrome 158 and **54 / 54** in Edge 159 (18 UI, 13 English/Japanese, currency and printed estimate, 22 quality, 1 restart); axe 0 violations on 4 screens × 2 languages plus the drafting state in both browsers. With 312 estimates the list API p95 was 26 ms (Chrome run) and 7 ms (Edge run); the list page rendered in at most 322 ms (Chrome) and 169 ms (Edge), well inside the plan's 3 s limit. Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

## 18. Review round 11 (2026-12-14): GST/HST number, English final review

- **GST/HST registration number on the printed estimate**: the issuer details live in the i18n dictionary (`issuer.*` in `src/lib/i18n.ts`), so the number was added there the same way: `issuer.gstLabel` ("GST/HST No." / "GST/HST 登録番号") and `issuer.gstNumber`, a clearly fictional demo value "123456789 RT0001 (demo)" / "123456789 RT0001（デモ）". It prints in the issuer block only on CAD estimates that charge GST/HST (`tax_rate > 0`); it is not printed on JPY estimates or on a CAD estimate with 0% GST. Japan's qualified invoice registration number (T + 13 digits) was not added: a JPY estimate is not a qualified invoice, and adding it would need a second demo value and its own rules, so it is left out of scope.
- **Docs**: `docs/final-review.md` is now English; the Japanese original moved to `docs/final-review.ja.md` (`git mv`) and the two link to each other. The English README marks links to Japanese-only documents with "(Japanese)"; the Japanese README links the Japanese final review.
- **Tests**: `print-estimate.test.tsx` checks the number and label on a CAD estimate in English and Japanese, its absence on a JPY estimate in both languages, and one new test that a CAD estimate with 0% GST has no number (8 tests in the file); `print-terms.test.ts` checks the demo value and both labels. The two printed-estimate browser checks in `i18n-check.cjs` now also check the number on the CAD estimate in both languages and its absence on the JPY estimate. `docs/screenshots/print-estimate.png` and `desktop-preview.png` (both show the CAD sample) were re-taken at 2x from a local production build with the fictional seed data.
- **Results** (local, Windows 11): **310 / 310** unit and integration tests in 55 suites, line coverage **98.6%** (branch 92.9%, functions 95.9%); system tests **54 / 54** in Chrome 158 and **54 / 54** in Edge 159 (18 UI, 13 English/Japanese, currency and printed estimate, 22 quality, 1 restart); axe 0 violations in both browsers. With 312 estimates the list API p95 was 5 ms (Chrome run) and 62 ms (Edge run); the list page rendered in at most 78 ms (Chrome) and 362 ms (Edge).

## 19. Review round 12 (2026-12-14): copy names follow the UI language

- **Defect**: duplicating an estimate always prefixed the title with the Japanese "[複製] ", also for English users.
- **Fix**: `POST /api/estimates/[id]/duplicate` takes an optional body `{ "lang": "en" | "ja" }` (the same field the AI draft endpoint uses). English gives "Copy of …", Japanese keeps "[複製] …". Both the list row and the estimate page send the current UI language. A request with no body or an unknown language keeps "[複製] ", so existing API callers see no change. The 200 UTF-16-unit title limit applies to both prefixes. Requirements REQ-005 (EN and JA) were updated.
- **Tests**: `estimates.test.ts` checks English, Japanese, no body and an unknown language; `boundaries.test.ts` checks a maximum-length title with the English prefix. The "English text has no Japanese" check in `i18n.test.ts` now also covers server-generated text (every API error message, every AI draft error in English, the English copy prefix, and demo drafts for every sample in CAD and JPY), and `error-codes.test.ts` calls the real routes in English mode (a duplicate, AI drafts for every sample, two draft errors) and checks that no Japanese comes back. Client names are copied from the request as written, so they are not checked. New browser check in `i18n-check.cjs`: duplicate from the list in English gives "Copy of …", and from the estimate page in Japanese gives "[複製] …".
- **Results** (local, Windows 11): **313 / 313** unit and integration tests in 56 suites, line coverage **98.7%** (branch 92.9%, functions 96.0%); type check and production build passed; system tests **55 / 55** in Chrome 158 and **55 / 55** in Edge 159 (18 UI, 14 English/Japanese, 22 quality incl. axe with 0 violations, 1 restart). With 315 estimates the list API p95 was 17 ms (Chrome run) and 15 ms (Edge run); the list page rendered in at most 210 ms (Chrome) and 252 ms (Edge).

## 20. Review round 13 (2026-12-14): English is the default copy prefix

- **Change**: a duplicate request with no body, or with a language other than `ja`, now gets the English prefix "Copy of …" (the app's default language), not "[複製] …". Only `{ "lang": "ja" }` gives "[複製] …". The screens already send the UI language, so nothing changes for them; only API callers that send no language see "Copy of". REQ-005 (EN and JA) was updated.
- **Tests**: `estimates.test.ts` TC-030 now expects "Copy of" without a body, and TC-030b checks `en`, `ja`, no body, an unknown language and the wrong-case `JA`. The maximum-length title check in `boundaries.test.ts` now duplicates without a body ("Copy of") and with `ja` ("[複製] "). Test counts are unchanged.
- **Results** (local, Windows 11): **313 / 313** unit and integration tests in 56 suites (`npm test`), line coverage **98.7%** (branch 92.9%, functions 96.0%); type check and production build passed; system tests **55 / 55** in Chrome 158 and **55 / 55** in Edge 159 (18 UI, 14 English/Japanese, 22 quality incl. axe with 0 violations, 1 restart). With 315 estimates the list API p95 was 14 ms (Chrome run) and 17 ms (Edge run); the list page rendered in at most 217 ms (Chrome) and 236 ms (Edge).

## 21. Review round 14 (2026-12-14): where each drafted row came from

- **Feature** (REQ-014): after an AI draft, the text field is replaced, in the same box, by the sent text with the phrases behind each row highlighted (soft terracotta fill and underline). The side panel lists every drafted row with "from: “…”" / "根拠：「…」" or "no exact source in the text" / "本文に該当する箇所なし". Hovering or focusing a row highlights its phrases, and hovering or focusing a phrase highlights its rows. Rows and phrases are focusable, each phrase has `aria-describedby` pointing at its rows, and "Edit text" brings the text field back. Quotes in Japanese are marked `lang="ja"`.
- **Data**: the draft response has a new `sources` field, one list of `{ start, end }` ranges per row, relative to the trimmed text. Demo mode returns the ranges of the keywords its rules matched; rows it adds itself (project management, testing without a testing keyword, the fallback requirements row) have none. Claude and the local model get `source_quotes` in the schema and one new prompt rule (exact phrases from the request, in its own language). The server looks each quote up, exactly and then ignoring letter case (only when lower-casing keeps positions), and drops quotes it cannot find. Every range passes `validateSpans` before it is returned (`src/lib/draft-sources.ts`): whole numbers inside the text, not empty, at most 300 characters, not splitting a surrogate pair, sorted and merged, at most 5 per row. The browser re-checks that ranges fit the text it sent.
- **Layout**: the source view and the text field share a fixed 176 px box. The side panel now takes the height of the main column and scrolls inside, so a long draft no longer grows the panel. Measured in Chrome and Edge: the AI panel height (463 px) and the form's position were the same before and after the draft, and hovering every row and phrase caused 0 layout shift. Highlights use a 150 ms color transition (0.01 ms with reduced motion).
- **Tests**:
  - New `draft-sources.test.ts` (25): range checks, quote lookup including Japanese text and a lower-casing edge case, keyword ranges, segments, alignment with the sanitised rows, demo ranges for every sample in EN and JA, Claude quotes found, missed and found ignoring case, and the API response.
  - New `draft-sources.test.tsx` (8): highlighted text, "from" text, `aria-describedby`, hover and focus linking both ways, Japanese, bad ranges ignored, "Edit text" and samples.
  - Updated expectations in `ai-draft.test.ts` and `local-model.test.ts` for the new `sources` field.
  - Browser, `i18n-check.cjs` (+2): sources in English (hover, Tab to a phrase, focus a row, no Japanese in the app's own text, "Edit text") and in Japanese.
  - Browser, `quality-check.cjs` (+4): 150 ms highlight transitions, panel height, form position and hover shift; reduced motion; axe on the source view with a row highlighted, in English and Japanese.
- **CI finding**: on the first CI run, the new axe check on the source view reported `color-contrast` in both browsers, although it passed locally. The check ran while the 150 ms highlight was still fading in on the slower CI machine. It now waits 400 ms for the steady state, which passes in both browsers on CI, and it prints the failing nodes if it ever fails again.
- **README media**: `ai-draft.gif` now shows a row lighting up its phrases and a phrase lighting up its row; new `ai-sources.png`; `ai-draft.png` re-taken (fictional sample email, local production build, `docs/evidence/readme-media.cjs`).
- **Results** (local, Windows 11): **346 / 346** unit and integration tests in 64 suites, line coverage **98.7%** (branch 93.0%, functions 96.1%); type check and production build passed (new-estimate first-load JS 124 → 126 kB); system tests **61 / 61** in Chrome 158 and **61 / 61** in Edge 159 (18 UI, 16 English/Japanese, 26 quality, 1 restart); axe 0 violations, including the source view in both languages.

### Lighthouse on `/estimates/new` (13.8.0, desktop preset, local production builds in demo mode)

The new-estimate page is measured on first load, before a draft. The two builds were served side by side and measured alternately, 3 times each. "Before" is the copy-default branch (#22); "after" is this branch.

| Run | Performance before → after | Accessibility | CLS | LCP before → after | TBT before → after |
| --- | --- | --- | --- | --- | --- |
| 1 | 100 → 100 | 100 → 100 | 0.0015 → 0.0015 | 255 → 263 ms | 0 → 0 ms |
| 2 | 100 → 100 | 100 → 100 | 0.0015 → 0.0015 | 258 → 270 ms | 0 → 0 ms |
| 3 | 100 → 100 | 100 → 100 | 0.0015 → 0.0015 | 297 → 281 ms | 5 → 1 ms |

An earlier, unpaired baseline run while the PC was busy gave 85–92. As noted in section 16, unpaired Lighthouse numbers on a shared laptop are not comparable.

## 22. Review round 15 (2026-12-15): friendlier visual design

- **Why**: the owner found the screens hard-looking: no rounded corners, plain system fonts, and too much text.
- **Look**: warm page background `#f7f4ef`, a light header (`#fffdf9`, dark text, the active language as a dark pill), white cards with soft shadows instead of hard borders, radii 12 / 16 / 22 px and pill-shaped buttons, filters and search. The AI draft panel and the list's call to action are a peach gradient (`#fff4ec` → `#fde3d4`) with dark text and the terracotta button. Saving and printing use a warm charcoal button. Uppercase, letter-spaced labels (table headers, section names, the AI eyebrow, summary currency labels, "How it works") are now sentence case. The app had no monospace fonts; numbers keep `tabular-nums`.
- **Fonts**: Plus Jakarta Sans (Latin, preloaded, one 27 kB file) and Noto Sans JP (not preloaded; next/font self-hosts it as unicode-range slices, so a browser loads only the slices for the Japanese characters on screen). Both are downloaded at build time; no runtime request goes to Google. First-load JS is unchanged (list 118 kB, new estimate 126 kB).
- **Less text** (EN and JA kept in parity): one small "Demo" / "デモ" badge replaces "Demo mode (rule-based, no API key)", and the result line no longer repeats "(demo mode)"; the AI panel's long help paragraph and the list hero's step line (both repeated the three steps) are gone; the list hero body, the summary note, the three form hints, the drafting hints, the local-model badge and the empty-list messages are shorter; the AI panel's feedback link duplicated the footer's and was removed.
- **Printed estimate**: kept as it was (ink table rules, light fills, one terracotta rule, grayscale-safe), with the new font and a sentence-case "Estimate" title instead of the letter-spaced "ESTIMATE" (Japanese keeps "見 積 書"). The A4 checks (long text and 60 rows) pass.
- **Layout shift**: the pipeline summary's loading placeholder was re-measured with the new fonts (182 px desktop, 500 px at 375 px; the loaded English summary is 182 / 500 px).
- **Tests**: expectations updated for the new copy (`pages.test.tsx`: "Demo" badge, "Local model", empty-list messages, one feedback link; `print-estimate.test.tsx`: the title element reads "Estimate"; `i18n-check.cjs`: "Estimate" title and the result line). There are no pixel-comparison baselines in this repo; the README images are re-taken with `docs/evidence/readme-media.cjs`.
- **Screenshots**: before/after at deviceScaleFactor 1, desktop 1280 px and 375 px, English and Japanese, list / new estimate / preview: `docs/screenshots/redesign-2026-12-15/{before,after}/`. README images and GIF re-taken from a local production build in demo mode.
- **Results** (local, Windows 11): **346 / 346** unit and integration tests in 64 suites, line coverage **98.65%** (branch 92.96%, functions 95.93%). One of four runs had a single failing test that passed on the three re-runs (the run's output was not kept, so the test is not named); typecheck and production build passed; system tests **61 / 61** in Chrome and **61 / 61** in Edge (18 UI, 16 English/Japanese, 26 quality, 1 restart); axe 0 violations on every checked screen in both languages and both browsers. With 315 estimates the list API p95 was 13 ms (Chrome run) and 5 ms (Edge run); the list page rendered in at most 343 ms (Chrome) and 96 ms (Edge).

### Lighthouse (13.8.0, desktop preset, local production builds in demo mode)

`origin/main` and this branch served side by side and measured alternately, 3 runs each (median shown). CPU load was 49% when the runs started and 8% when they ended (other programs on the PC).

| Page | Performance before → after | Accessibility | CLS before → after | LCP before → after (median) | TBT before → after (median) |
| --- | --- | --- | --- | --- | --- |
| List `/` | 100 → 100 (all runs) | 100 → 100 | 0 → 0.0002 | 230 → 297 ms | 6 → 0 ms |
| New estimate `/estimates/new` | 100 → 100 | 100 → 100 | 0.0015 → 0.0018 | 275 → 288 ms | 0 → 0 ms |
| Estimate preview | 100 → 100 | 100 → 100 | 0 → 0 | 455 → 582 ms | 0 → 0 ms |

Scores did not drop. LCP is 13–127 ms later, the cost of the web font (text is repainted when Plus Jakarta Sans arrives); it stays well inside the "good" range (under 2.5 s).

## 23. Review round 16 (2026-12-15): one row action, the rest in a "…" menu

- **Why**: every list row showed Edit, Duplicate and Delete at the same weight, so the table read as a column of buttons.
- **Change**: Edit stays visible as the row's one action. Duplicate and Delete moved into a "…" menu button (`src/components/RowActionsMenu.tsx`) named "More actions for <project>" / "「<project>」のその他の操作" (new key `list.moreActions` in both dictionaries), with `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`. The menu follows the WAI-ARIA menu button pattern: `role="menu"` / `menuitem` (items have `tabindex="-1"`), Enter / Space / ArrowDown open it on the first item and ArrowUp on the last, arrows wrap, Home / End, Escape closes and returns focus to the button, Tab closes it and continues from the button, a press outside closes it, and the page keeps one open menu at a time. Delete keeps its confirm step and is red in the menu (soft red fill when active); after the dialog focus is back on the button. Duplicate is unchanged (confirm, then POST with the UI language). While another action runs the items are `aria-disabled` and do nothing.
- **Placement**: the menu is `position: fixed`, placed from the button's box (right edges aligned, below the button, flipped above near the bottom of the window, kept 8 px inside the window) and follows the button when the page or the table scrolls, so the table's horizontal scroll area cannot clip it and opening it shifts nothing. Desktop: the "…" button is 32 × 28 px, the same height as Edit, so rows keep their 53 px height (measured on both builds). At 640 px and below, Edit, the "…" button and the menu items are at least 44 px tall (the "…" button is 44 × 44). Radius, soft shadow and pill buttons use the existing tokens; the 120 ms open animation stops with `prefers-reduced-motion`.
- **Tests**:
  - New `row-actions-menu.test.tsx` (12): attributes and unique ids, open with click (what Enter / Space do natively) / ArrowDown / ArrowUp, arrows with wrapping, Home / End, Escape and Tab with focus return, click outside and one open menu, Delete cancelled (no request, focus back) and confirmed (DELETE for that row), Duplicate (confirm, POST with `lang`), Japanese name, placement inside a 375 px window (right edge clamped, flipped above, follows scroll), busy state.
  - `pages.test.tsx`: the calm-row test now expects `Edit` and the "…" button; the three delete tests open the menu first.
  - `quality-check.cjs` (+5): real-key check in the browser (Enter, Space, ArrowUp, arrows, Home, End, Escape, Tab, click outside, one open, 0 layout shift while opening, Delete confirm dismissed keeps the estimate and focus returns); at 375 px with touch in English and Japanese (44 px targets, menu fully on screen and drawn above the table, no animation with reduced motion, axe with the menu open); axe on the desktop list with the menu open and Delete focused, in both languages.
  - `i18n-check.cjs`: the English duplicate check opens the "…" menu, then picks Duplicate.
- **Screenshots** (deviceScaleFactor 1, desktop 1280 px and 375 px, English and Japanese, full page, the rows, and on "after" the menu open): `docs/screenshots/row-actions-2026-12-15/{before,after}/`. README images `desktop-list.png`, `i18n-list-en.png` and `i18n-list-ja.png` re-taken at 2× from a local production build in demo mode with the fictional seed data (same steps as `docs/evidence/readme-media.cjs`).
- **Results** (local, Windows 11): **358 / 358** unit and integration tests in 65 suites (`npm run test:coverage`), line coverage **98.69%** (branch 93.22%, functions 96.32%); type check and production build passed (list first-load JS 118 → 119 kB); system tests **66 / 66** in Chrome 158 and **66 / 66** in Edge 159 (18 UI, 16 English/Japanese, 31 quality, 1 restart); axe 0 violations on every checked screen, including the open menu, in both languages and both browsers. With 315 estimates the list API p95 was 11 ms (Chrome run) and 5 ms (Edge run); the list page rendered in at most 198 ms (Chrome) and 87 ms (Edge). Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

### Lighthouse on the list `/` (13.8.0, local production builds in demo mode)

`origin/main` and this branch served side by side with the same seed data and measured alternately, 3 runs each per preset (median shown). CPU load was 27% when the runs started and 15% when they ended (other programs on the PC).

| Preset | Performance before → after (runs) | Accessibility | Best practices | CLS before → after (median) | LCP before → after (median) | TBT before → after (median) |
| --- | --- | --- | --- | --- | --- | --- |
| Desktop | 100 → 100 (all runs) | 100 → 100 | 100 → 100 | 0.0002 → 0.0002 | 293 → 292 ms | 0 → 0 ms |
| Mobile (default) | 97 → **100** (97, 91, 99 → 99, 100, 100) | 100 → 100 | 100 → 100 | 0.025 → 0.025 | 1218 → 1211 ms | 152 → 82 ms |

Scores did not drop and CLS is unchanged. The mobile CLS of 0.025 is the same on `main` (it is not from this change). The mobile spread on `main` comes from Total Blocking Time on a shared PC; one fewer button pair per row is a slightly smaller DOM.

## 24. Review round 17 (2026-12-15): "Try it in 60 seconds" deep link

- **Why**: a visitor from the README had to find the new-estimate page, pick a sample and press the button before seeing the point of the app.
- **Change**: `/estimates/new?sample=<slug>` opens the new-estimate form with that sample request pasted. Slugs are new, stable and URL-safe: `inquiry-email`, `app-requirements`, `english-request` (`src/lib/sample-slugs.ts`; the samples themselves are unchanged and not localized). In demo mode the draft runs at once through the same route and code as a manual run (the free rule-based drafter, no paid API), and the page shows the source view with highlighted phrases, the rows with "from" text and the filled form, exactly as after pressing the button. Focus moves to the result heading ("Filled N line items into the form", `tabindex="-1"`, so it is not in the Tab order) and the existing `role="status"` region announces the draft. With Claude or a local model the text is only pasted and the app waits for a click; if the mode cannot be read, nothing is drafted. Unknown or empty values open the normal empty form with no error. Nothing is saved until Save is pressed. `?lang=en|ja` (any page) picks the language and remembers it like the toggle, so the Japanese README link opens in Japanese with Japanese rows.
- **Performance fix found by Lighthouse before merge**: the first version read the query in the browser only, so the pasted text appeared after the scripts ran and became the Largest Contentful Paint (mobile LCP **2.8 s** instead of 1.2 s, Performance 72–96 instead of 97–98). Known slugs are now rewritten (`next.config.ts`, `beforeFiles`, the address bar keeps the link) to one page per sample prerendered at build time (`src/app/estimates/new/sample/[slug]/page.tsx`), so the sample text is in the HTML and painted with the first frame. The highlights are later drawn into the same box, so there is no new LCP candidate and no layout shift. Other spellings (letter case, spaces) still work through the browser-side fallback. The page stays static.
- **Japanese deep link without a language switch**: `?sample=<slug>&lang=ja` is rewritten first to a Japanese variant of each sample page (`src/app/estimates/new/sample/[slug]/ja/page.tsx`, also prerendered). The root layout reads the route (`useSelectedLayoutSegments`, `routeLang` in `src/components/LanguageProvider.tsx`) and renders the whole page in Japanese on the server, including the header, the toggle and `<html lang="ja">`. After hydration the choice is saved like the toggle, without re-rendering text that is already Japanese. Before this, the Japanese link served the English HTML and switched after load (mobile Performance 88, desktop 95).
- **Mode badge**: the eyebrow line now reserves exactly the badge's height (24.6 px) before the mode is known, so the panel no longer moves down 4 px when the badge arrives (CLS on the English deep link 0.0018 → 0). Measured box sizes on the new-estimate page are identical to `main` in English and Japanese.
- **Design**: unchanged. New styles are a focus outline on the result heading after a deep-linked draft (same accent outline as other focus rings) and the badge-height reservation above, which leaves the final layout identical.
- **Tests**:
  - New `sample-deeplink.test.ts` (11): slugs, query parsing (known, case and spaces, unknown, empty, missing, next to `lang=ja`), `?lang=` parsing, one static page per slug, the rewrite pattern matches only exact known slugs, the Japanese rewrite comes first and needs `lang=ja` exactly, `routeLang` is Japanese only on `/estimates/new/sample/<slug>/ja`.
  - New `sample-deeplink.test.tsx` (18): the Japanese sample page is Japanese in the server HTML and in the first client render, drafts in Japanese, saves Japanese over a saved English choice, and `<html lang>` follows the route; demo mode drafts once through the real draft route (English; Japanese via `?lang=ja`; Japanese from the saved choice), with the source view, rows, focus on the result heading and no save request; Claude and local-model modes and an unreadable mode make no draft request; unknown, empty and missing samples give the empty form with no error; a failed draft shows the error and leaves focus alone; the sample text is in the server-rendered HTML and stays in the same box until the highlights arrive.
  - `legacy-migration.test.ts`: the old API aliases are now read from `rewrites().afterFiles`.
  - `i18n-check.cjs` (+3): the English and the Japanese deep links in a real browser (the Japanese one is checked to arrive as Japanese HTML with `<html lang="ja">`) (result text, focus, highlighted phrases, rows in the right language, no request other than the draft, estimate count unchanged), and unknown / empty samples.
  - `quality-check.cjs` (+2): for each language, focus on the result heading and in view, the status region, axe 0 violations, and layout shift: English 0 (limit 0.01); Japanese 0.0099 (limit 0.02), the remaining shift is the Noto Sans JP slices replacing the system font, while the same page with only `?lang=ja` (English HTML switched after load) measures 0.057.
- **Results** (local, Windows 11): **387 / 387** unit and integration tests in 70 suites (`npm run test:coverage`), line coverage **98.71%** (branch 93.58%, functions 96.46%); type check and production build passed (new-estimate first-load JS 126 kB, unchanged; the six sample pages are static, 126 kB); system tests **71 / 71** in Chrome 158 and **71 / 71** in Edge 159 (18 UI, 19 English/Japanese, 33 quality, 1 restart); axe 0 violations on every checked screen in both languages and both browsers, including the deep-linked draft. Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

### Lighthouse (13.8.0, local production builds in demo mode)

`origin/main` and this branch served side by side with the same seed data and measured alternately, 3 runs each (median shown; Performance lists every run). CPU load was 11% when the runs started and 2% when they ended.

| Page | Preset | Performance before → after (runs) | A11y | CLS before → after | LCP before → after | TBT before → after |
| --- | --- | --- | --- | --- | --- | --- |
| List `/` | Desktop | 100 → 100 (all runs) | 100 → 100 | 0.0002 → 0.0002 | 293 → 292 ms | 0 → 0 ms |
| List `/` | Mobile | 99 → 100 (97, 100, 99 → 100, 100, 99) | 100 → 100 | 0.025 → 0.025 | 1212 → 1210 ms | 125 → 68 ms |
| `?sample=english-request` | Desktop | 100 → 100 (all runs) | 100 → 100 | 0.0018 → **0** | 288 → 287 ms | 0 → 0 ms |
| `?sample=english-request` | Mobile | 99 → 99 (99, 98, 100 → 99, 99, 98) | 100 → 100 | 0.0035 → **0** | 1209 → 1210 ms | 95 → 128 ms |
| `?sample=inquiry-email&lang=ja` | Desktop | 100 → 100 (all runs) | 100 → 100 | 0.0018 → 0.0017 | 291 → 290 ms | 0 → 0 ms |
| `?sample=inquiry-email&lang=ja` | Mobile | 100 → **89** (97, 100, 100 → 88, 89, 98) | 100 → 100 | 0.0035 → 0 | 1208 → 1210 ms | 69 → 439 ms |
| `?lang=ja` (no sample) | Mobile | 100 → 95 (100, 100, 100 → 96, 94, 95) | 100 → 100 | 0.0035 → 0.111 | 1209 → 1211 ms | 78 → 142 ms |

- English and the list: equal to `main` (CLS on the English deep link drops to 0 with the badge-height reservation).
- Japanese deep link, desktop: 100 like `main`; the earlier client-side switch (95, CLS 0.047) is gone.
- **Japanese deep link, mobile: still 89, below the target of 99.** `main` is not like for like here (it ignores `?lang=ja` and serves the English page). The remaining cost is the Japanese web font, not the deep link or a language switch: the page loads 29 Noto Sans JP slices (629 kB; the English page loads 4 fonts, 261 kB in all), and Chrome's long animation frames with 4x CPU slowdown show style and layout of the Japanese text as the long work (1.3 s for the first layout, 0.4 s when the slices replace the system font), not scripts. With the font files blocked the same page has TBT 0; with the draft request blocked it is still 70–74. Any Japanese page pays this on `main` too. Raising it needs a font-loading change (for example preloading or subsetting the Japanese font for these pages, or `font-display: optional`, which would show the system font on a first visit), so it is left as a follow-up for a decision.
- **Known follow-up, plain `?lang=ja`** (no sample): served as the English page and switched to Japanese after load (CLS 0.111 on mobile). This is the same as `main` for visitors with Japanese saved; only the sample links are prerendered in Japanese.
- *Re-measured in section 25 (Japanese system fonts):* the Japanese deep link on mobile is now 96 (median of 5). The plain `?lang=ja` follow-up was **still open** at that point (fixed in section 26): `/estimates/new?lang=ja` on mobile has CLS 0.111 on 3 of 5 runs on the branch and 2 of 5 on `main` (the AI panel's text field moves when the English HTML switches to Japanese after load; the web font only changed which runs hit it). `/?lang=ja` stays at 0.0025.

## 25. Review round 18 (2026-12-15): Japanese in the device's own fonts

- **Why**: the Noto Sans JP web font was the remaining cost on Japanese pages (section 24: 29 font files, 629 kB on the Japanese deep link, and the style and layout work when the slices replaced the fallback). The owner approved using the device's Japanese fonts instead.
- **Change**: Noto Sans JP is removed (`src/app/layout.tsx`). Plus Jakarta Sans stays the Latin font (next/font, preloaded, one 27 kB file) and comes first in `--font-sans`, so Latin letters and digits keep it; it has no Japanese glyphs, so Japanese falls through to `"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Yu Gothic", Meiryo, "Noto Sans CJK JP", sans-serif` (`src/app/globals.css`). In Chrome on Windows, `CSS.getPlatformFontsForNode` reports Yu Gothic UI for Japanese text on the list, the new-estimate form and the preview (it was the "Noto Sans JP" web font on `main`).
- **Printed estimate**: Yu Gothic UI has narrow proportional kana and a half-width middle dot (「翻訳･ローカライズ」), which looked cramped on the A4 見積書. Print media uses the same stack without Yu Gothic UI, so Windows prints in Yu Gothic (full-width kana and 「・」) and Apple devices in Hiragino; layout, rules and fills are unchanged. Checked with print media at A4 width (`print-a4-ja.png`) and a Chrome PDF (one page).
- **Design**: no other visual change; sizes, weights, colors and spacing are the same. Japanese glyph shapes now follow the device.
- **Tests**: no unit test asserted the font. `quality-check.cjs`: the Japanese deep link's layout-shift limit is now the same as English (`< 0.01`; measured 0 in Chrome and Edge, was 0.0099 with Noto Sans JP), and its comment no longer describes the web font swap. The baseline the same check measures, `/estimates/new?lang=ja` (English HTML switched after load), is 0.0041 in Chrome and 0.026 in Edge (0.057 in section 24).
- **Screenshots** (deviceScaleFactor 1, Japanese saved, desktop 1280 px and 375 px: list, new-estimate deep link `?sample=inquiry-email&lang=ja` after the draft, preview; and the printed A4 estimate): `docs/screenshots/ja-system-font-2026-12-15/{before,after}/`.
- **Results** (local, Windows 11): **387 / 387** unit and integration tests in 70 suites (`npm run test:coverage`), line coverage **98.71%** (branch 93.58%, functions 96.46%); type check and production build passed (first-load JS unchanged: list 119 kB, new estimate 126 kB); system tests **71 / 71** in Chrome 158 and **71 / 71** in Edge 159 (18 UI, 19 English/Japanese, 33 quality, 1 restart); axe 0 violations on every checked screen in both languages and both browsers. With 315 estimates the list API p95 was 6 ms (Chrome run) and 5 ms (Edge run). Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

### Lighthouse (13.8.0, local production builds in demo mode, seeded)

`origin/main` and this branch served side by side and measured alternately (the build that goes first swaps every round), 5 runs each per page and preset, median shown (Performance lists every run). The whole run was pinned to the performance cores (`start /affinity FFF`). CPU load before each pair was 13–31% (median 22%; other programs on the PC). Font bytes are the transfer size of all font requests on the page.

| Page | Preset | Fonts before → after | Performance before → after (runs) | TBT before → after | LCP before → after | CLS before → after |
| --- | --- | --- | --- | --- | --- | --- |
| `/estimates/new?sample=inquiry-email&lang=ja` | Mobile | 29 files, 629 kB → **1 file, 27 kB** | 91 → **96** (91, 77, 93, 92, 75 → 95, 89, 96, 97, 97) | 381 → 219 ms | 1216 → 986 ms | 0 → 0.017 |
| `/estimates/new?sample=inquiry-email&lang=ja` | Desktop | 629 → 27 kB | 100 → 100 (all runs) | 0 → 0 ms | 290 → 253 ms | 0.0017 → **0** |
| `/?lang=ja` (list) | Mobile | 21 files, 464 kB → **27 kB** | 100 → 96 (97, 100, 100, 100, 100 → 95, 100, 91, 98, 96) | 64 → 234 ms | 1208 → **759 ms** | 0.0025 → 0.0025 |
| `/?lang=ja` (list) | Desktop | 464 → 27 kB | 100 → 100 (all runs) | 0 → 8 ms | 291 → 210 ms | 0.027 → 0.021 |
| `/estimates/new?sample=english-request` | Mobile | 4 files, 76 kB → 27 kB | 99 → 99 | 116 → 123 ms | 1208 → 811 ms | 0 → 0 |
| `/estimates/new?sample=english-request` | Desktop | 76 → 27 kB | 100 → 100 (all runs) | 0 → 0 ms | 289 → 227 ms | 0 → 0 |
| List `/` | Mobile | 8 files, 211 kB → 27 kB | 99 → 97 (100, 99, 92, 100, 99 → 100, 97, 88, 99, 97) | 102 → 202 ms | 1208 → 761 ms | 0.025 → 0.025 |
| List `/` | Desktop | 211 → 27 kB | 100 → 100 (all runs) | 0 → 0 ms | 289 → 212 ms | 0.0002 → 0.0002 |

| `/estimates/new?lang=ja` (plain, section 24 follow-up) | Mobile | 25 files, 546 kB → 27 kB | 83 → 89 (80, 93, 74, 83, 95 → 87, 90, 82, 89, 91) | 667 → 384 ms | 1219 → 865 ms | 0.0003 → 0.111 (runs: 0.0003, 0.111, 0.0003, 0.0003, 0.111 → 0.111, 0.111, 0, 0, 0.111) |
| `/estimates/new?lang=ja` (plain) | Desktop | 546 → 27 kB | 100 → 100 (one 99 on the branch) | 11 → 17 ms | 293 → 248 ms | 0.054 → 0.027 |

The last two rows are a separate batch of 5 rounds (same setup, CPU load 10–27%, median 26%). Accessibility was 100 on every run of both builds.

- **Fonts**: every page now loads one font file (Plus Jakarta Sans, 27 kB). On `main` the English list and the English deep link also loaded Noto Sans JP slices (the list shows a Japanese seed estimate; the form has full-width punctuation), 211 kB and 76 kB.
- **Japanese deep link, mobile: 91 → 96** (TBT 381 → 219 ms, the sum of long tasks 1128 → 811 ms), still below the target of 99 set in section 24. LCP and FCP are about 0.2–0.45 s earlier on every page, because the first paint no longer waits for font files.
- **Mobile TBT on the two list pages went up (64 → 234 ms, 102 → 202 ms) although the work went down.** The sum of long tasks is lower on the branch (`/?lang=ja` 569 → 538 ms, `/` 548 → 507 ms; style and layout time 1082 → 696 ms and 644 → 495 ms), but First Contentful Paint moved from about 1.21 s to 0.76 s, before the hydration and first layout task (about 0.78 s). TBT only counts long tasks after FCP, so that task is now counted. The same task exists on `main`; it simply ran before the first paint there.
- **CLS**: Japanese desktop deep link 0.0017 → 0; the mobile deep link shows 0.017 on the branch (0 on `main`), the same value on all five runs. It is the form card at the bottom edge of the phone screen moving down once when the drafted rows arrive, not a font swap, and `main` has it too: measured in Chrome at 412 × 823 with a layout-shift observer, `main` 0.023 and the branch 0.016 (only the form card on the branch; the form card and a sample chip on `main`). Lighthouse did not record it on `main` in these five runs (the cause was not investigated further). The desktop check in `quality-check.cjs` measures 0 in Chrome and Edge.
- **Known follow-up, plain `?lang=ja` (re-measured)**: still open, and not caused by fonts (fixed in section 26). `/estimates/new?lang=ja` is served as English HTML and switched to Japanese after load; on mobile the AI panel's text field then moves (CLS 0.111). The shift is bimodal on both builds (2 of 5 runs on `main`, 3 of 5 on the branch), so the medians 0.0003 → 0.111 are a coin flip rather than a regression; on desktop the same switch is 0.054 → 0.027. `/?lang=ja` is 0.0025 on both. Removing it needs the page itself served in Japanese (like the sample links in section 24), which is a separate change.

## 26. Review round 19 (2026-12-15): `?lang=ja` served in Japanese by the server

- **Why**: the follow-up from sections 24 and 25. `/?lang=ja` and `/estimates/new?lang=ja` were served as English HTML and switched to Japanese after load; on a phone the AI panel's text field then moved (Lighthouse mobile CLS 0.111 on most runs of `/estimates/new?lang=ja`).
- **Change** (same approach as the Japanese sample links): `next.config.ts` rewrites `?lang=ja` (exactly) on `/`, `/estimates/:id` (which includes `/estimates/new`), `/estimates/:id/edit` and `/estimates/:id/preview` to a Japanese variant with a trailing `ja` segment: `app/ja/page.tsx`, `app/estimates/new/ja/page.tsx`, `app/estimates/[id]/ja/page.tsx`, `app/estimates/[id]/edit/ja/page.tsx`, `app/estimates/[id]/preview/ja/page.tsx`. Each re-exports the original page. `routeLang` (`src/components/LanguageProvider.tsx`) now recognises these routes (and only these shapes), so the root layout renders the header, the page and `<html lang="ja">` in Japanese on the server, and the first client render matches. The address bar keeps the link. The rules run after the sample rules, so `?sample=<slug>&lang=ja` still goes to the sample page.
- **Static stays static**: `/ja` and `/estimates/new/ja` are prerendered (`○`) and served with `x-nextjs-cache: HIT`, like `/` and `/estimates/new`; the estimate pages were already rendered per request (`ƒ`) and stay so. No cookie and no request headers are read, so no page became dynamic. First-load JS is unchanged (list 119 kB, new estimate 126 kB).
- **Saved language**: unchanged. `?lang=ja` is still saved like the toggle; EN on a Japanese variant switches to English and saves it; the plain URLs with a saved Japanese choice still switch after load (a static page cannot know the saved choice). Other spellings (`?lang=JA`) still use the browser-side switch.
- **Design**: no visual change.
- **Tests**:
  - `sample-deeplink.test.ts` (+2, 1 changed): the rewrite list and order, each rule needs `lang=ja` exactly, each Japanese variant is the same page component, and `routeLang` accepts the six Japanese route shapes and rejects 15 others (for example `/estimates/ja`, `/estimates/new/edit/ja`, a slug or id named `ja`).
  - New `lang-routes.test.tsx` (4): the server HTML of the list and the new-estimate variants is Japanese (heading, toggle, `<html lang="ja">`, also on `/estimates/<id>/preview/ja`), the plain list stays English; the first client render is Japanese over a saved English choice, Japanese is then saved and EN still switches and saves; a saved Japanese choice on the plain route still applies after load.
  - `i18n-check.cjs` (+1): in a real browser, `/?lang=ja`, `/estimates/new?lang=ja` and an estimate's page, edit and preview with `?lang=ja` arrive as Japanese HTML; `/`, `/estimates/new`, `/?lang=en` and an estimate without the query arrive in English; EN on `/?lang=ja` switches and is kept on `/`.
  - `quality-check.cjs` (+1): at 375 px with touch, `/?lang=ja`, `/estimates/new?lang=ja` and an estimate with `?lang=ja` arrive with `<html lang="ja">`, have a layout shift under 0.01 (measured **0** on all three in Chrome and Edge) and axe 0 violations. The deep-link check's baseline (`/estimates/new?lang=ja`, desktop) is now 0 (0.0041 in Chrome and 0.026 in Edge in section 25).
- **Results** (local, Windows 11): **393 / 393** unit and integration tests in 72 suites (`npm run test:coverage`), line coverage **98.75%** (branch 93.63%, functions 96.46%); type check and production build passed; system tests **73 / 73** in Chrome 158 and **73 / 73** in Edge 159 (18 UI, 20 English/Japanese, 34 quality, 1 restart); axe 0 violations on every checked screen in both languages and both browsers. With 315 estimates the list API p95 was 12 ms (Chrome run) and 5 ms (Edge run); the list page rendered in at most 112 ms (Chrome) and 106 ms (Edge). Raw results: [Chrome](evidence/results-chrome/) · [Edge](evidence/results-edge/).

### Lighthouse (13.8.0, local production builds in demo mode, seeded)

`origin/main` (348909b) and this branch served side by side and measured alternately (the build that goes first swaps every round), 5 runs each per page and preset, median shown (Performance and mobile CLS list every run), pinned to the performance cores. CPU load before each pair was 7–29% (median 17%). Both builds load one font file (27 kB) on every page.

| Page | Preset | Performance before → after (runs) | TBT before → after | LCP before → after | CLS before → after (runs) |
| --- | --- | --- | --- | --- | --- |
| `/estimates/new?lang=ja` | Mobile | 96 → **99** (96, 96, 89, 96, 93 → 99 ×5) | 108 → 100 ms | 953 → 945 ms | **0.111 → 0** (0.111, 0.111, 0, 0.111, 0.111 → 0 ×5) |
| `/estimates/new?lang=ja` | Desktop | 100 → 100 (all runs) | 2 → 0 ms | 221 → 245 ms | 0.027 → **0** |
| `/?lang=ja` | Mobile | 95 → **99** (91, 95, 89, 96, 99 → 99, 98, 98, 100, 99) | 264 → 102 ms | 759 → 806 ms | 0.0025 → **0** (all runs) |
| `/?lang=ja` | Desktop | 100 → 100 (one 99 → one 93) | 4 → 0 ms | 211 → 211 ms | 0.021 → **0.0021** |
| `/` | Mobile | 90 → 99 (90, 97, 88, 100, 78 → 87, 99, 85, 100, 100) | 428 → 132 ms | 816 → 758 ms | 0 → 0.025 (0, 0.025, 0, 0.025, 0 → 0, 0.025, 0, 0.025, 0.025) |
| `/` | Desktop | 100 → 100 (all runs) | 0 → 0 ms | 210 → 210 ms | 0.0002 → 0.0002 |
| `?sample=inquiry-email&lang=ja` | Mobile | 98 → 93 (98, 98, 89, 99, 94 → 82, 96, 87, 98, 93) | 177 → 302 ms | 941 → 1063 ms | 0 / 0.017 on both (2 of 5 runs each) |
| `?sample=inquiry-email&lang=ja` | Desktop | 100 → 100 (all runs) | 0 → 0 ms | 240 → 248 ms | 0 → 0 |

Accessibility was 100 on every run of both builds.

- **Target met**: mobile CLS on `/estimates/new?lang=ja` is 0 on every run (was 0.111 on 4 of 5), and on `/?lang=ja` 0 (was 0.0025); both under 0.01. Mobile Performance on both went up (96 → 99, 95 → 99).
- **The Japanese sample deep link is not changed by this branch** (it was already served in Japanese; its route and HTML are the same), so its lower median in the table (98 → 93) was re-measured on its own: 7 more alternating mobile rounds of it and of the English deep link (CPU load 10–25%, median 19%) gave main 80 and the branch 83 (runs 91, 76, 80, 72, 77, 83, 85 → 93, 80, 68, 91, 83, 73, 98), and on the English deep link 89 → 82 with the branch ahead on 3 of 7 rounds. Over all 12 rounds the Japanese deep link's median is 87 on `main` and 89 on the branch. The spread on both builds (68–99) is this machine, not the change.
- **Mobile CLS on `/` (0.025)** is the same shift as before (section 23, on `main` too); it shows on 2 or 3 of 5 runs on either build.
- **Not covered**: a visitor who saved Japanese with the toggle and opens a plain URL still gets the English HTML switched after load (static pages cannot read the saved choice without becoming dynamic).

## 27. Review round 20 (2026-12-15): AI draft quality on 20 fictional emails

- **Why**: the only quality evidence for drafted rows was a 5-email smoke test. This round measures the local-model path field by field on 20 emails, with labels fixed before the run.
- **Change** (no app behaviour changed): 20 fictional emails and their labels in `eval/draft/` (committed first, on their own); `src/scripts/draft-eval/run.mts` sends each email through the unchanged `draftEstimate` with `AI_PROVIDER=ollama` (temperature 0, no seed, as in the app) and saves raw outputs plus the model digest; `score.ts` and `report.mts` score them. `scripts/test.cjs` now also copies `scripts/` into the isolated test workspace so the scorer can be unit-tested.
- **Results of the evaluation** (`qwen2.5:7b-instruct` Q4_K_M, Ollama 0.40.22, CPU only): recall 41 / 51 expected items (80%; EN 74%, JA 88%), unit right 28 / 41, quantity right 31 / 41, price in range 38 / 41, 10 of 84 rows unrequested, 1 excluded row, 0 failed drafts; 4 English drafts partly or wholly in Japanese, 5 Japanese drafts lost a stated client name. Weak; see [draft-eval.md](draft-eval.md). Claude (paid) was not called.
- **Tests**: new `draft-eval-score.test.ts` (13).
- **Results** (local, Windows 11): **406 / 406** unit and integration tests in 76 suites (`npm run test:coverage`), line coverage **98.75%** (branch 93.63%, functions 96.46%; the scorer is outside the coverage scope, which is `lib/`, API routes and components); type check passed. One earlier run of the same suite, while the model was running on the same CPU, failed the timing-based motion test in `estimate-form.test.tsx` (the total had already reached its final value); it passed on the rerun with the CPU idle. No runtime code changed, so the system tests run in CI (Chrome and Edge).

## 28. Review round 21 (2026-12-16): draft language, client name and unit labels

- **Why**: section 27's evaluation found English emails drafted in Japanese (11 rows in 4 drafts), Japanese emails losing a stated client name (5 of 9), and mixed unit labels.
- **Change** (Claude and the local model; demo mode unchanged):
  - The draft language is the email's own (`detectTextLang`), the UI language only when the text is too short to tell. Rows in the wrong language get one retry with a stricter instruction; if still wrong (or the retry fails) the draft is kept with `warnings: ["languageMismatch"]`, and the AI panel shows a notice in English or Japanese.
  - The prompt describes where the client name is (greeting, self-introduction, signature); an empty name is then filled by `findClientName` (`src/lib/client-name.ts`) from the request's own text only.
  - Trailing unit labels are rewritten to the app's labels in the draft language (`src/lib/units.ts`), before the language check.
  - The eval scripts can write and compare a second run (`EVAL_RUN`), and the scorer counts rows not in the email's language.
- **Not re-measured**: the 20-email evaluation was not run again after these changes (a re-run was started and stopped on request), so no after-fix quality numbers are claimed. The rules were written after reading those 20 drafts; their tests use other fictional text.
- **Tests**: new `draft-language.test.ts` (14), `client-name.test.ts` (6), `units.test.ts` (7); `draft-eval-score.test.ts` +2; `draft-sources.test.tsx` +1 (the warning in both languages, absent otherwise); `ai-draft.test.ts` and `local-model.test.ts` updated for the email-language rule.
- **Results** (local, Windows 11): **439 / 439** unit and integration tests in 88 suites (`npm run test:coverage`), line coverage **98.69%** (branch 93.91%, functions 96.46% → 96.72%); type check and production build passed. The system tests run in CI (Chrome and Edge); the only UI change is the warning line, which appears only on a flagged model draft.

## 29. Review round 22 (2026-12-19): the list hero shows an email becoming an estimate

- **Why**: the list page's hero only described the AI draft in words. It now shows it: a built-in sample email types itself, then the drafted line items and the total with tax appear one by one (English sample in English, Japanese sample in Japanese).
- **Change**: `src/lib/hero-demo.ts` takes the sample text and the demo drafter's own output (at most 5 rows, the rest summed in one "more rows" line; total from `taxLines`), so nothing in the demo is written by hand. `src/components/HeroDemo.tsx` plays it once per language. Every element is laid out from the first frame and hidden until its turn, so the card never changes height; the caret takes no room in the line, so typing never reflows the text. Each row fades in 240 ms. With reduced motion the finished state shows at once and the caret is not drawn. The panels are `aria-hidden`; a one-line summary is read instead. On screens under 980 px the demo goes below the call to action, and under 560 px its two panels stack.
- **Tests**: new `hero-demo.test.ts` (3: content per language matches the drafter, totals add up, currency) and `hero-demo.test.tsx` (3: typing then rows and total, reduced motion, screen-reader summary in Japanese); two new quality checks (the email types, rows and total appear with fades within 300 ms, the hero keeps its height, no layout shift, demo right of the copy; reduced motion on a 375 px phone: finished at once, below the call to action, no horizontal scroll).
- **Found while testing**: the first caret (2 px wide plus margins) pushed the rest of the line as it moved, which the row-menu and `?lang=ja` layout-shift checks caught; a negative margin now cancels its width. In CI, Edge still failed the row-menu check: an inline-block caret also adds a line-break opportunity mid-word, so a line could wrap differently while typing. The caret is now a plain inline box with a left border (no break opportunity, no net width), and both checks pass locally. Known and not new: when Japanese is chosen only in the browser's storage (not `?lang=ja`), the page switches language after loading and shifts; `main` measured 0.006 / 0.050 / 0.099 at 1280 / 1000 / 700 px, this branch 0.018 / 0.074 / 0.110, because the Japanese sample email is longer than the English one.
- **Results** (local, Linux, Node 22): **466 / 466** unit and integration tests in 97 suites (`npm run test:coverage`), line coverage **98.64%** (branch 93.74%, functions 96.86%); type check and production build passed; system tests **36 / 36** quality checks plus the restart check in Playwright Chromium (`npm run test:browser`), axe 0 violations on the list in both languages. Chrome and Edge run in CI.


## 30. Review round 23 (2026-12-20): totals roll their changed digits, line items slide into place

- **Why**: typing a quantity or a unit price changed the subtotal, tax and total in one jump, so it was hard to see which part moved; removing a line made the rows below jump up.
- **Change**: two free, MIT-licensed libraries. `@number-flow/react` 0.6.2 rolls only the digits that changed in the subtotal, tax, PST and total lines (`src/components/MoneyFlow.tsx`, grouped with `NumberFlowGroup` so they move together, 450 ms). The rolling digits are `aria-hidden`; each line's plain amount is in a visually hidden span, so screen readers and text search read it once. While a total is invalid it is a plain dash, and while an AI draft counts up the existing count-up runs as before. `@formkit/auto-animate` 0.11.0 slides the other rows into place when a line is added or removed (180 ms); rows now have stable keys, so removing line 2 removes that row, and the slide is paused for the one update in which an AI draft replaces the rows (that has its own staggered reveal). Both libraries skip their motion when the OS asks for reduced motion.
- **Tests**: `estimate-form.test.tsx` +2 (removing a middle line keeps the other lines' values; each total is read once as plain text and the rolling digits are hidden, a dash with no rolling digits while invalid); new `money-flow.test.ts` (1: text around the number per language and currency). The quality checks read the total from the row's own last cell, because the rolling digits live in a shadow root that Playwright's CSS locators also search.
- **Results** (local, Linux, Node 22): **480 / 480** unit and integration tests in 104 suites (`npm run test:coverage`), line coverage **98.84%** (branch 93.81%, functions 97.00%); type check and production build passed; system tests **20 / 20** language checks, **36 / 36** quality checks and the restart check in Playwright Chromium (`npm run test:browser`). Chrome and Edge run in CI.
