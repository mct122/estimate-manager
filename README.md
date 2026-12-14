# Estimate Manager

[日本語](README.ja.md) | English

[![CI](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml) ![Unit + integration tests](https://img.shields.io/badge/unit%20%2B%20integration%20tests-243%20passing-brightgreen) ![Coverage](https://img.shields.io/badge/line%20coverage-98.3%25-brightgreen) ![System tests](https://img.shields.io/badge/system%20tests-49%2F49%20in%20Chrome%20%2B%20Edge%20CI-brightgreen) ![Accessibility](https://img.shields.io/badge/axe%20WCAG%202.1%20AA-0%20violations-brightgreen) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An estimate (見積書) tool for freelancers and small teams: line items, tax, order status and A4 printing in one place, plus an **AI draft** that turns a client email into estimate line items with Claude.

**Live demo: https://estimate-manager-demo.vercel.app** (demo mode with fictional sample data; it resets from time to time)

![Pasting a client email and getting priced line items in the form](docs/screenshots/ai-draft.gif)

*Paste a client email, press one button, review the drafted rows and the total, then save. Nothing is saved until a person presses Save.*

## Case Study: a sales problem I hit and solved myself

**The problem.** Before becoming an engineer I led a sales team. Every new inquiry meant reading the client's email, working out what was actually being asked for, and retyping it as an estimate: project name, client name, and one row per work item with a quantity and a unit price. The judgment was the valuable part; the retyping was not, and it was where mistakes crept in.

**What I built.** A focused estimate app first (validated input, safe totals, status tracking, print-ready A4), then an AI draft on top of it: paste the inquiry, press one button, and the form fills with a title, the client's name and priced line items. A list of points to confirm with the client ("deadline is end of March, check capacity") appears next to it. Nothing is saved until the salesperson has reviewed it and pressed Save: the AI drafts, the human decides.

**What I measured** (demo mode, production build, Google Chrome via Playwright, 2026-12-13; script: [`docs/evidence/ai-draft-check.cjs`](docs/evidence/ai-draft-check.cjs), raw results: [`ai-draft-results.json`](docs/evidence/ai-draft-results.json)):

| Sample request | Line items drafted | Form fields filled | Characters no longer typed by hand | Click to filled form |
|---|---|---|---|---|
| Japanese inquiry email (196 chars) | 6 | 20 | 137 | 80 ms |
| Internal app requirements (116 chars) | 7 | 22 | 145 | 78 ms |
| English request (173 chars) | 7 | 23 | 157 | 64 ms |

In all three, the drafted estimate saved through the normal form; in the one request that named no client, the only edit was typing the client name. These numbers are for the rule-based demo mode, so they show the workflow (fields filled, typing saved), not the quality of Claude's answers. The live Claude path is covered by tests with a fake client (request shape, schema, refusals, errors, rate limit) but its output quality has not been measured: the public demo intentionally never calls the paid API.

**Next, with real users:** time the whole "email in, estimate sent" task before and after, and track how many drafted rows salespeople change before saving.

## AI Draft (Claude)

![AI draft filling the estimate form from a client email](docs/screenshots/ai-draft.png)

- **Live mode**: set `ANTHROPIC_API_KEY` and the server calls Claude (`claude-opus-5-5` by default, override with `ANTHROPIC_MODEL`) through the official TypeScript SDK with **structured outputs** (a Zod schema), so the reply is always parseable JSON. Server-side refusal fallbacks are enabled.
- **Demo mode** (default without a key, or forced with `AI_DEMO_MODE=1`): a deterministic, rule-based drafter runs instead, with no network and no secrets, and the UI labels it "Demo mode". The public demo uses this mode, so it never spends API credits.
- **Guardrails**: the email is passed to Claude as data inside `<request>` tags, not as instructions. Every draft (from Claude or demo mode) is clamped to what the form accepts: whole-number quantities ≥ 1, prices ≥ 0, text within column limits, at most 30 rows. API errors, refusals and unparseable replies return clear messages (502/422) instead of a broken form.
- Code: [`src/lib/ai-estimate.ts`](src/lib/ai-estimate.ts), [`src/lib/demo-drafter.ts`](src/lib/demo-drafter.ts), [`src/app/api/estimates/draft/route.ts`](src/app/api/estimates/draft/route.ts). Tests use a fake SDK client, so CI needs no key.

## Design: Ink & Terracotta

The look is its own, not stock framework blue: deep navy **ink** for structure (header, primary buttons, the AI panel), one warm **terracotta** accent kept for the main action and focus rings, and cool gray surfaces with white cards. Colors, radii, shadows and spacing are CSS variables at the top of [`src/app/globals.css`](src/app/globals.css); components use only the variables. Money uses tabular figures so columns line up. On the new-estimate screen the AI draft is the hero, always open at the top (paste the email on the left, "How it works" on the right, which turns into the points to confirm once a draft lands); the list page leads with the same call to action. Every text color meets WCAG AA, and axe reports 0 violations on every screen in both languages.

## Currencies: CAD and JPY

Each estimate has its own currency. A new estimate in the English UI starts in **Canadian dollars with 5% GST**; in the Japanese UI it starts in **yen with 10% consumption tax**. The currency select changes the unit labels, every total on screen and on the printed estimate (`CA$1,234` / `¥1,234`), and the usual tax rate unless you typed your own. The AI draft prices rows in the chosen currency: Claude is told the currency and Canadian or Japanese market rates, and demo mode uses round sample rates (CA$800 a day instead of ¥80,000). Amounts are whole dollars or yen; there is no exchange-rate conversion. CAD estimates can add **BC PST (7%)** as its own line next to GST; the form notes that PST applies to goods and prewritten software, while most services (custom development included) are exempt, so it stays 0 unless you set it. The list has a currency filter (All / CAD / JPY) so totals in different currencies are never compared by eye. Older databases get the new columns automatically, with existing estimates kept as JPY without PST.

## Pipeline summary

Above the list, one card per currency shows **won this month** (tax included, by the date the estimate was marked won), what is **awaiting a reply** (sent, not yet decided) and the **win rate** (won ÷ won + lost, so drafts and open quotes do not drag it down). Currencies are never added together. The summary follows the currency filter; the status filter and search only narrow the table. The win date is stored when the status becomes "won" and cleared if it changes back, so editing an old estimate does not move it into this month. API: `GET /api/estimates/summary?currency=CAD|JPY`.

## Long lists: pages and sorting

The list shows **20 estimates a page** with "Showing 21–40 of 310" and Previous / Next. Project, Client, Total and Created sort by clicking the column header (`aria-sort` tells screen readers the order); text columns start A to Z, Total and Created start largest / newest first, and a second click flips it. Sorting by Total groups by currency first, because CA$1,000 and ¥1,000 are not comparable. Any new filter, search or sort starts again on page 1, and if a delete empties the last page the list steps back one page.

API: `GET /api/estimates?sort=created|title|client|total&order=asc|desc&page=2&per_page=20` (at most 100 a page). The body is still a plain array and the match count is in the `X-Total-Count` header, so callers that read the whole list keep working. The `ORDER BY` comes only from a whitelist, `id` breaks ties so no row repeats or goes missing between pages, and anything else gets a 400. Checked with 310 estimates in Chrome and Edge: 20 rows a page, page 2 and the Total sort match the API.

## API errors

Every error response is `{ "error": "<English message>", "code": "<stable code>" }`, for example `{ "error": "title is required (1-200 characters).", "code": "title_required" }`. The screens never show `error`: they look up `code` in the EN / 日本語 dictionary, so the English page never shows Japanese text and the Japanese page never shows English. All 22 codes are listed in [`src/lib/api-errors.ts`](src/lib/api-errors.ts); tests check that each has both translations, that every API route answers in this shape, and that no Japanese text is left in the API code. The AI draft endpoint also sends a `code`, and its message already follows the `lang` in the request.

Older integrations that still call `/api/invoices` (the app's first name for estimates) keep working: `/api/invoices` and `/api/invoices/...` are aliases of the same handlers for every method, answered with `Deprecation: true` and a `Link` to the new path. Old `/invoices/...` pages redirect to `/estimates/...`, and a database file or tables from the old naming are renamed on first start with the data kept.

## English / Japanese

The app opens in **English**. An **EN / 日本語** switch in the header changes every screen at once (list, form, validation messages, AI panel, the printable estimate and money formatting: `CA$1,234` / `1,234 カナダドル`, `¥1,234` / `1,234 円`). The choice is saved in the browser, and anything already typed into the form stays when you switch. The AI draft follows the selected language too: Claude is told the output language, and demo mode has English and Japanese wording for every rule.

| English | 日本語 |
| --- | --- |
| ![Estimate list in English](docs/screenshots/i18n-list-en.png) | ![Estimate list in Japanese](docs/screenshots/i18n-list-ja.png) |

- Code: [`src/lib/i18n.ts`](src/lib/i18n.ts) (one dictionary, typed keys) and [`src/components/LanguageProvider.tsx`](src/components/LanguageProvider.tsx).
- Tests: both languages must have the same keys and placeholders, English text must contain no Japanese, and a scan fails the build if a page or component hard-codes Japanese. [10 browser checks](docs/evidence/i18n-check.cjs) cover the default language, switching, persistence after reload, keeping form input, validation messages, AI drafts in each language, and a CAD estimate from form to list to preview.

## Screens and Main Flow

Create (or AI-draft from an email) → adjust line items and check totals → save → search and edit → change status / duplicate as a draft → open the project name to preview and print. Each list row keeps one status control (a colored select, no duplicate badge) and three quiet text actions (Edit, Duplicate, Delete); Delete only turns red on hover or focus and always asks first.

![Estimate list with fictional data](docs/screenshots/desktop-list.png)
![Preview showing totals and status](docs/screenshots/desktop-preview.png)
<details><summary>Line item input on mobile</summary>

<img src="docs/screenshots/mobile-form.png" width="320" alt="Mobile screen with line item fields stacked vertically" />

</details>

## My Role

This is a personal project, so I handled everything from planning to verification.

- **Planning and requirements**: Decided the target users and the problem to solve, and defined requirements with acceptance criteria and explicit non-goals (authentication, multiple users, payments) in the [requirements](docs/requirements.md)
- **Design decisions**: Chose a small setup (SQLite, a single Next.js project, print CSS) and recorded the reasons in a [decision record](docs/adr/001-local-scope.md)
- **Implementation and repair**: Reproduced and fixed the filter/update mismatch, missing note validation, print overflow for long line items, and duplicate saves from repeated clicks on the save button
- **AI feature**: Designed the draft-then-review flow, the structured-output schema, the input/output guardrails and the key-free demo mode
- **Verification**: Wrote the [test plan](docs/test-plan.md) and ran it: 243 unit and integration tests (backend and React components), 49 system tests in Chrome and Edge including accessibility, security and performance, and a read-only check of the deployed demo ([test report](docs/test-report.md))

## Key Decisions

| Decision | Why | How it is checked |
| --- | --- | --- |
| The AI drafts, a person saves | An estimate goes to a client, so a person must read every row before it exists | Nothing is written to the database by the draft endpoint; tests and the live smoke check confirm it |
| English first, with an in-page EN / 日本語 switch and CAD / JPY | The audience is in Canada; the original users were in Japan | Dictionary parity tests, a scan for hard-coded Japanese, browser checks in both languages and both currencies |
| A written test plan with exit criteria, plus a smoke check of the live demo | Green unit tests alone missed a real bug | The live smoke check caught English emails losing their page count; fixed with a regression test |
| No paid API calls for the public demo or for evaluation | Keep the demo free to run and safe to share | Rule-based demo mode, a rate limit on live mode, and an honest "not measured yet" for Claude's output quality |
| Every change passes CI before it merges | Small, safe releases | Type check, 243 tests with a 90% coverage gate, the build, and the system tests in Chrome and Edge |

## Tech Stack

TypeScript / Next.js App Router / React / SQLite (`node:sqlite`) / Anthropic TypeScript SDK + Zod / CSS.

- The UI and the API live in the same Next.js project, so only one process is needed.
- SQLite foreign keys and transactions prevent half-saved estimates and line items.
- Print CSS shares the same layout between the screen and the document, so no separate PDF service is needed.

See the [architecture](docs/architecture.md), [design](docs/design.md), and [decision record](docs/adr/001-local-scope.md) for the reasons and constraints (Japanese).

## Run and Verify

Requires Node.js 24 and npm. Verified with Node.js 24.12.0 / npm 11.6.2. No environment variables are needed (the AI draft runs in demo mode).

```powershell
cd src
npm ci
npm run dev -- --port 3107
```

Open `http://127.0.0.1:3107`. On the first API call, `src/data/estimates.db` is created. Set `SEED_SAMPLE_DATA=1` to start with fictional sample estimates, and `ANTHROPIC_API_KEY` (in `src/.env.local`, never committed) to use live Claude.

```powershell
# Run inside src. Stop the dev server before building.
npm run typecheck
npm run test:coverage   # unit + integration tests; fails under 90% line coverage
npm run build
npm run test:browser    # system tests in Chrome; set BROWSER_CHANNEL=msedge for Edge (CI runs both)
node ../docs/evidence/smoke-check.cjs   # read-only check of the deployed demo
```

`npm test` copies only the source into a temporary folder and runs against an empty, dedicated database. The existing `data/` folder is not copied. If creating a junction is denied in a restricted Windows environment, see the [test procedure](docs/testing.md).

## Deploy a Demo (Vercel)

1. Import the repository in Vercel and set **Root Directory** to `src`. Next.js and Node.js 24 are detected from `package.json`.
2. Add the environment variable `AI_DEMO_MODE=1` so the public demo never calls the paid API.
3. Deploy. On Vercel the database lives in the function's temporary storage and is seeded with fictional sample estimates. It resets whenever an instance is recycled, which suits a demo; it is not persistent storage.

## Verified Quality

Testing follows a written **[test plan](docs/test-plan.md)** (unit, integration, system and deployed-demo levels; backend, frontend, screens, accessibility, security and performance), and the latest run is in the **[test report](docs/test-report.md)**. Latest full run on 2026-12-14 (UTC):

| Level | Result |
| --- | --- |
| Unit + integration | **243 / 243** passed: API routes with SQLite, libraries, and React components (jsdom + Testing Library); line coverage **98.3%** (branch 91.7%) |
| System (Playwright) | **49 / 49** in **Chrome and Edge**: 18 UI flows, 11 English/Japanese and currency checks, 19 quality checks, 1 restart check. Both browsers run in CI on every pull request |
| Accessibility | axe-core, WCAG 2.1 A/AA: **0 violations** on every screen in both languages; keyboard-only flow and visible focus checked |
| Security | security headers, HTML/script in data never runs, SQL-like search text is plain text, oversized input rejected, AI rate limit (429) |
| Performance | with 310 estimates: list API p95 14 ms (Chrome run) / 6 ms (Edge run), list page shown in under 0.15 s; 50 simultaneous saves all correct |

Testing found and fixed two accessibility defects (low-contrast table headers, missing focus ring on line-item inputs); see the report. `npm audit` reported 0 vulnerabilities. GitHub Actions runs the type check, the unit and integration tests with a 90% coverage gate, the production build, and the system tests in Chrome and in Edge (two parallel jobs) on every push to `main` and every pull request. Earlier records: [completion criteria and final review](docs/final-review.md), [test record (Japanese)](docs/testing.md).

## Limitations and Sources

This is not a production multi-user system. Authentication, CSRF protection, audit logs, Safari and Firefox, physical printers, and multi-instance load testing are not supported or not verified. The AI rate limit counts per server instance; enable live Claude only on a deployment you trust. Demo-mode unit prices are illustrative sample values, not market data. The test plan and report are in English; the other documents in `docs/` are in Japanese.

No third-party screenshots or text are reproduced, and all companies in the samples are fictional. See the [sources](docs/sources.md), [requirements](docs/requirements.md), and [operations guide](docs/operations.md) for backup and recovery. Released under the [MIT License](LICENSE).
