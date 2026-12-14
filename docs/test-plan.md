# Test Plan

Estimate Manager · version 0.1.0 · written 2026-12-14 · results in the [test report](test-report.md)

## 1. Purpose

Show, with repeatable evidence, that a salesperson can create, edit, find, print and AI-draft estimates in English or Japanese without wrong totals, lost input or unsafe behaviour, and that the public demo can never spend money on the paid AI API.

## 2. Scope

| In scope | Out of scope (stated, not hidden) |
| --- | --- |
| Backend: validation, totals and rounding, SQLite storage and transactions, REST API routes, AI draft (live mode with a fake SDK client, demo mode), rate limiting, security headers | Authentication and per-user permissions (not a requirement; see [requirements](requirements.md)) |
| Frontend: React components (form, list, AI panel, language toggle) | Real Anthropic API calls (cost; the owner declined paid evaluation) |
| Screens: full user flows in a real browser, both languages, mobile widths, print layout | Safari and Firefox, physical printers, OS print dialogs |
| Non-functional: accessibility (WCAG 2.1 AA), keyboard use, XSS and injection input, performance with 300 estimates, concurrent saves, restart persistence | Multi-instance load testing, penetration testing by a third party |
| Deployed demo: read-only smoke test | Uptime monitoring |

## 3. Test levels

| Level | What it proves | Tool | Where it runs |
| --- | --- | --- | --- |
| **Unit** | Each function or component behaves correctly on its own, including edge cases | `node:test`, jsdom + Testing Library (components), fake `fetch` and fake SDK client | `npm test` locally and in CI |
| **Integration** | API route + validation + SQLite work together: status codes, rollback on failure, stored values, AI route + drafter + language | `node:test` calling the real route handlers against a fresh SQLite file | `npm test` locally and in CI |
| **System** | The built production app works end to end in a real browser, including non-functional requirements | Playwright on `next start` with an empty database; axe-core for accessibility | `npm run test:browser` (Chrome, and Edge with `BROWSER_CHANNEL=msedge`) |
| **Acceptance / smoke** | The deployed public demo answers correctly and stays in demo mode | `node docs/evidence/smoke-check.cjs` (read-only) | After each deploy |

## 4. Test design by viewpoint

| Viewpoint | Unit | Integration | System |
| --- | --- | --- | --- |
| **Calculation** | rounding of tax (e.g. 333 × 3% → 10), safe-integer limits, dash shown for invalid totals | totals stored = subtotal + tax; recalculated on update and duplicate | created estimate shows ¥343; 50 parallel saves keep exact totals |
| **Validation** | required fields, 0–100 tax, whole numbers, length limits, both languages' messages | 400 for every invalid body, malformed JSON, non-finite numbers | form blocks invalid numbers before sending |
| **Data integrity** | — | transaction rollback on injected DB failure (create, update, duplicate), cascade delete | data identical after a server restart |
| **UI behaviour** | save once on double click, input kept on server/network error, list filters and search, delete confirmation | — | 16 flow checks (filters, search races, retry, duplicate, delete, mobile 320/375 px, A4 print) |
| **Language (EN/JA)** | dictionary parity, no Japanese in English text, no hard-coded Japanese in screens, toggle and storage | API messages and AI drafts per language | 11 checks: default English, switch, persistence, input kept, CAD estimate, messages, server errors, AI drafts |
| **Printed estimate (currency, tax, terms)** | valid-until date (issue date + days, across month/year ends and leap years), defaults per currency (Net 30 for CAD, end of the following month for JPY), EN/JA labels for every term, fictional issuer; preview page in both languages: CAD with GST 5% and JPY with 10% consumption tax | CAD and JPY totals stored and returned with `valid_until`; custom terms kept on update and copied on duplicate; invalid terms rejected with stable codes; `CHECK` constraints; migration of older databases | 2 checks: CAD estimate printed with issuer, valid until, Net 30 and GST in EN and JA; JPY estimate with consumption tax and custom validity in JA and EN |
| **AI draft** | request shape (model, structured output, fallbacks), sanitising, refusal/error mapping, demo rules (titles and points to confirm in EN/JA), local-model provider with fake fetch and a fake local HTTP server (streaming, timeout, invalid JSON) | demo draft saved through the normal API | demo drafts fill the form in each language |
| **Motion** | rows animate in order with only opacity/transform and settle within 300 ms; with prefers-reduced-motion nothing animates and totals are final at once | — | real browser: staggered row animations ≤ 300 ms, totals count up, no layout shift; reduced-motion context shows final values at once; axe on the drafting state |
| **Security** | rate limiter, header list, `<request>` data tags | 429 after the limit in live mode; injection-like search text | security headers on pages and API; HTML/script in data never runs; SQL-like search is plain text; oversized input rejected |
| **Accessibility** | roles and names used by tests (`getByRole`, labels) | — | axe-core WCAG 2.1 A/AA on 4 screens × 2 languages; keyboard-only flow; visible focus |
| **Performance** | — | — | 300 estimates: list API p95, first render; 50 simultaneous saves |
| **Compatibility** | — | — | Chrome and Edge (Chromium) on Windows |

## 5. Environment

- Windows 11, Node.js 24, npm 11, Next.js 15.5, React 19, SQLite via `node:sqlite`
- Chrome and Edge (stable channel) driven by Playwright 1.62; axe-core 4.14
- CI: GitHub Actions on Ubuntu with Node 24 (type check, unit + integration tests with a 90% line-coverage gate, production build)
- Test data is always fictional and every run uses a new, empty database; no real customer data and no API keys are used

## 6. Entry and exit criteria

**Entry:** type check and production build pass.

**Exit (release):**
1. All unit and integration tests pass; line coverage of `lib/`, API routes, components and the list page ≥ 90%.
2. All system checks pass in Chrome and Edge, with zero axe-core WCAG 2.1 AA violations.
3. List API p95 < 500 ms and list page render < 3 s with 300 estimates on the test machine.
4. `npm audit` reports no known vulnerabilities.
5. Every defect found is fixed and covered by a test, or recorded as a known limitation.

## 7. How to run

```powershell
cd src
npm ci
npm run typecheck
npm run test:coverage      # unit + integration, coverage gate
npm run build
npm run test:browser       # system tests in Chrome (UI flows, EN/JA, quality)
$env:BROWSER_CHANNEL='msedge'; npm run test:browser   # same in Edge
node ../docs/evidence/smoke-check.cjs                 # deployed demo, read-only
```

## 8. Risks and how the plan covers them

| Risk | Coverage |
| --- | --- |
| A wrong total reaches a client | rounding and limits at unit level, stored totals at integration level, on-screen totals at system level |
| A double click creates two estimates | sync lock unit test + system check |
| The public demo spends API credits | demo mode forced by `AI_DEMO_MODE=1`, checked by the smoke test; rate limit for live mode |
| A pasted email contains HTML or instructions | rendered as text (system XSS check); sent to Claude as data in `<request>` tags (unit) |
| Mixed languages on one screen | dictionary tests + static scan for hard-coded Japanese + browser checks |
| Low-vision or keyboard users cannot use the form | axe-core, keyboard-only flow, visible-focus check |

## 9. Defect handling

Each failure is reproduced, fixed in the code, and kept as a regression test. Defects and fixes from this cycle are listed in the [test report](test-report.md#4-defects-found-and-fixed).
