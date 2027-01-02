# Estimate Manager

> **Try it in 60 seconds:** open [estimate-manager-demo.vercel.app/estimates/new?sample=english-request](https://estimate-manager-demo.vercel.app/estimates/new?sample=english-request)\
> A sample client email is pasted and drafted for you at once (demo mode, free, nothing is saved).\
> Hover a drafted row to see the words in the email it came from, then scroll down to the priced form and total.

[日本語](README.ja.md) | English

[![CI](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml) ![Unit + integration tests](https://img.shields.io/badge/unit%20%2B%20integration%20tests-489%20passing-brightgreen) ![Coverage](https://img.shields.io/badge/line%20coverage-98.7%25-brightgreen) ![System tests](https://img.shields.io/badge/system%20tests-75%2F75%20in%20Chrome%20%2B%20Edge%20CI-brightgreen) ![Accessibility](https://img.shields.io/badge/axe%20WCAG%202.1%20AA-0%20violations-brightgreen) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An estimate (見積書) tool for freelancers and small teams: line items, tax, order status and A4 printing in one place, plus an **AI draft** that turns a client email into estimate line items with Claude.

**Live demo: https://estimate-manager-demo.vercel.app** (demo mode with fictional sample data; it resets from time to time)

![Demo with a fictional sample request: on the list page a client email types itself into priced line items; then Draft from an email drafts seven rows, hovering a row lights up the phrases it came from, and the total is CA$20,045](docs/screenshots/demo.webp)

*Paste a client email, press one button, and check each drafted row against the words in the email that produced it (hover a row to light up its phrases, or a phrase to light up its row). Then review the total and save. Nothing is saved until a person presses Save.*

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
- **Local model** (free): set `AI_PROVIDER=ollama` and the server calls any OpenAI-compatible local server, by default [Ollama](https://ollama.com) at `OLLAMA_BASE_URL=http://localhost:11434/v1` with `OLLAMA_MODEL=qwen2.5:7b-instruct`. The reply is constrained to the same JSON schema and passes the same validation as the Claude path. The request streams and waits up to 600 s (`OLLAMA_TIMEOUT_MS`), because a 7B model on a CPU-only laptop needs minutes, not seconds. The UI labels it "Local model". See [Local model, measured once](#local-model-measured-once).
- **Demo mode** (default without a key, or forced with `AI_DEMO_MODE=1`, which also wins over `AI_PROVIDER`): a deterministic, rule-based drafter runs instead, with no network and no secrets, and the UI labels it "Demo mode". It names the project from the email ("E-commerce site with Stripe checkout") and lists only the gaps the email leaves open (deadline, budget, page count, payment fees, hosting, who supplies text and photos, data format, users and roles). The public demo uses this mode, so it never spends API credits.
- **Guardrails**: the email is passed to Claude as data inside `<request>` tags, not as instructions. Every draft (from Claude or demo mode) is clamped to what the form accepts: whole-number quantities ≥ 1, prices ≥ 0, text within column limits, at most 30 rows. API errors, refusals and unparseable replies return clear messages (502/422) instead of a broken form.
- **Language and client name** (Claude and the local model): the draft is written in the language of the email itself (the UI language only when the text is too short to tell), so an English email gives English rows on the Japanese screen too. If the rows come back in the other language, the server asks once more with a stricter instruction; if they are still wrong it keeps the draft and the panel says "Some rows may not be in the language of the email". When the model leaves the client name empty, it is filled from the email's own "Company:" line, company name (株式会社…, Inc., K.K.), self-introduction or signature, never guessed ([`src/lib/client-name.ts`](src/lib/client-name.ts)). Unit labels at the end of a row are rewritten to the app's own, in the draft's language: "(hrs)" → "(hours)", "(人日)" → "(person-days)", "(ヶ月)" → "(months)", "(P)" → "(pages)", "(pcs)" → "(items)", "(一式)" → "(lump sum)" ([`src/lib/units.ts`](src/lib/units.ts)). On the Claude path the language retry is a second paid call, made only when the first answer fails the check. Demo mode is unchanged and follows the UI language.
- **Where each row came from**: after a draft, the text field shows the email with the phrases behind each row highlighted (soft terracotta fill and underline), and the side panel lists every drafted row with "from: “Stripe”, “payment”" or "no exact source in the text". Hovering or focusing a row lights up its phrases; hovering or focusing a phrase lights up its rows. Both are keyboard focusable, each phrase is described by its rows (`aria-describedby`), and "Edit text" brings the text field back. Demo mode returns the exact keywords that produced each row. Claude and the local model are asked for an exact quote per row, which the server finds in the email (exact, then ignoring letter case); a quote that is not in the email is dropped rather than guessed. When a row's quote only points back at an earlier order ("same setup as last quarter", "前回と同じ"), the row also says "Refers to an earlier order: confirm its specs and price with the client.": the quote is real, but the old order's specs and price are not in the email (suggested by a reader, 2026-12-16). When the estimate is saved, each drafted row keeps its phrases, and the estimate page shows them under the row on screen (not on the printed copy), so the reason a row was drafted or flagged is still there later; editing a row keeps them, and a duplicate copies them (suggested by a reader, 2026-12-18). The server checks every range before it is returned ([`src/lib/draft-sources.ts`](src/lib/draft-sources.ts)). The highlight fades in 150 ms (instant with reduced motion), and the source view uses the same box as the text field, so nothing on the page moves (measured: panel height and form position unchanged, 0 layout shift while hovering). First-load JS on the new-estimate page went from 124 to 126 kB; Lighthouse stayed at 100 for performance and accessibility on that page.

  <img src="docs/screenshots/ai-sources.png" width="720" alt="AI panel after a draft: the email with highlighted phrases; hovering the Payment integration row lights up Stripe and payment in the email" />

- **Motion**: while a draft runs, the side panel shows a "Drafting line items…" state in the same box the result will use. When the draft lands, the rows fade up one after another and the totals count up to the exact value, all within 300 ms, using only opacity and transform so nothing else on the page moves. With the OS setting "reduce motion" there is no animation: the final rows and totals appear at once. Rows use [Motion](https://motion.dev) 15.0.2 (MIT; its small `motion/mini` WAAPI animate plus `stagger`, about 5 kB more first-load JS on the new and edit pages: 119 → 124 kB); the count-up is a small `requestAnimationFrame` loop ([`src/components/draft-motion.ts`](src/components/draft-motion.ts)).
- Code: [`src/lib/ai-estimate.ts`](src/lib/ai-estimate.ts), [`src/lib/demo-drafter.ts`](src/lib/demo-drafter.ts), [`src/app/api/estimates/draft/route.ts`](src/app/api/estimates/draft/route.ts). Tests use a fake SDK client, a fake `fetch` and a fake local HTTP server, so CI needs no key and no model.

## Local model, measured once

Measured once on **5 fictional emails** with a **small local model** (qwen2.5:7b-instruct, Q4, Apache-2.0) through Ollama 0.40.22 on a CPU-only laptop (Intel i7-1280P, 32 GB RAM, no GPU). **Not Claude; n = 5.** Expected line items were written by hand from written rules before the run. Details, rules and raw outputs: [docs/local-model-eval.md](docs/local-model-eval.md).

| Email | Time | Expected items matched (script) | Rows to edit (script) |
| --- | ---: | :---: | :---: |
| Web site, 6 pages + form | 135.5 s | 5 / 5 | 1 |
| App feature (booking) | 280.3 s | 5 / 6 | 1 |
| Maintenance takeover (JA) | 219.6 s | 2 / 3 | 3 |
| Design only (JA) | 94.5 s | 2 / 3 | 2 |
| Vague request | 186.6 s | 4 / 5 | 4 |

All 5 replies were valid JSON. Read by hand, 18 of 22 expected items were usable as drafted and about 9 rows needed adding, changing or removing; the model also left two client names empty and once priced "2 hours a month" as 24 person-days. At 1.5 to 4.7 minutes per draft it is a free fallback, not a replacement for the demo or for Claude. The measurement also found a real bug (Node's `fetch` gives up after 300 s without headers), fixed in this version.

## AI draft quality: 20 emails, scored per field

A larger, field-by-field check of the same local-model path: **20 fictional emails** (10 English, 10 Japanese; CAD and JPY; short, messy, multi-item, ambiguous, with and without quantities). Expected line items, units, quantities, sane price ranges and excluded work were written and committed **before** the run; a unit-tested scorer compares the drafts. One run, `qwen2.5:7b-instruct` (Q4_K_M) on Ollama 0.40.22, temperature 0 as in the app. Details, rules, raw outputs and a hand reading: [docs/draft-eval.md](docs/draft-eval.md).

| Field | All (n = 20) | English | Japanese |
| --- | ---: | ---: | ---: |
| Expected items found (recall) | 41 / 51 (80%) | 20 / 27 (74%) | 21 / 24 (88%) |
| Unit right (of found) | 28 / 41 (68%) | 13 / 20 (65%) | 15 / 21 (71%) |
| Quantity right (of found) | 31 / 41 (76%) | 15 / 20 (75%) | 16 / 21 (76%) |
| Unit price in range (of found) | 38 / 41 (93%) | 20 / 20 (100%) | 18 / 21 (86%) |
| Unrequested rows | 10 / 84 (12%) | 6 / 46 (13%) | 4 / 38 (11%) |
| Rows the email excluded | 1 | 0 | 1 |

**The results are weak.** Every reply was valid JSON, but units and quantities are often wrong, 4 of the 10 English drafts slipped into Japanese (one entirely), and 5 Japanese drafts left a stated client name empty. It is a rough first pass that a person must correct, which is how the app is built (nothing is saved without review). n = 20 is small: per-language numbers rest on 10 emails each. **The live Claude path is not tested here, because it is a paid API.**

Since this run, the drafter keeps the draft in the email's language (one stricter retry, then a visible warning), fills an empty client name from the email's own signature or company line, and normalises unit labels; see [Language and client name](#ai-draft-claude). **These changes have not been re-measured on the 20 emails**, so the table above shows the app before them.

## Design: warm and friendly, one terracotta accent

The look is calm and rounded rather than dense: a warm paper background (#f7f4ef), a light header, white cards with soft shadows instead of hard borders, and rounded shapes everywhere (cards 22 px, panels 16 px, inputs 12 px, pill-shaped buttons and filters). One warm **terracotta** accent is kept for the main action and focus rings; the AI draft panel and the list's call to action sit on a soft peach gradient with dark text. Latin text is set in [Plus Jakarta Sans](https://fonts.google.com/specimen/Plus+Jakarta+Sans), self-hosted by `next/font` (no request to Google at runtime). Japanese uses the device's own fonts (Hiragino on Apple devices, Yu Gothic or Meiryo on Windows, Noto Sans CJK JP on Android and Linux), so a Japanese page downloads no font files beyond the Latin one; the printed estimate prefers Yu Gothic over the narrower Yu Gothic UI on Windows. Labels and column names are sentence case, money uses `tabular-nums` so columns line up, and copy is kept short (one small "Demo" badge instead of repeated notices). Colors, radii, shadows and spacing are CSS variables at the top of [`src/app/globals.css`](src/app/globals.css). Every text color meets WCAG AA, axe reports 0 violations on every screen in both languages, and motion stops with `prefers-reduced-motion`. The printed A4 estimate keeps its ink rules and light fills, with a sentence-case "Estimate" title. Before/after screenshots: [`docs/screenshots/redesign-2026-12-15/`](docs/screenshots/redesign-2026-12-15/); Japanese web font → system fonts: [`docs/screenshots/ja-system-font-2026-12-15/`](docs/screenshots/ja-system-font-2026-12-15/).

## Currencies: CAD and JPY

Each estimate has its own currency. A new estimate in the English UI starts in **Canadian dollars with 5% GST**; in the Japanese UI it starts in **yen with 10% consumption tax**. The currency select changes the unit labels, every total on screen and on the printed estimate (`CA$1,234` / `¥1,234`), and the usual tax rate unless you typed your own. The AI draft prices rows in the chosen currency: Claude is told the currency and Canadian or Japanese market rates, and demo mode uses round sample rates (CA$800 a day instead of ¥80,000). Amounts are whole dollars or yen; there is no exchange-rate conversion. CAD estimates can add **BC PST (7%)** as its own line next to GST; the form notes that PST applies to goods and prewritten software, while most services (custom development included) are exempt, so it stays 0 unless you set it. The list has a currency filter (All / CAD / JPY) so totals in different currencies are never compared by eye. Older databases get the new columns automatically, with existing estimates kept as JPY without PST.

The printed estimate follows the estimate's own currency, not the page language: a CAD estimate prints `CA$` amounts with a **GST 5%** line, a JPY estimate prints yen with **10% consumption tax**, and the labels are in English or Japanese. Each estimate also has a **validity period** (30 days by default, 1-365; printed as "Valid until" = issue date + days) and **payment terms** (Net 30 by default for CAD, "end of the following month" for JPY; due on receipt, Net 15, Net 45 and Net 60 are also available), both set on the form. In the list, a **sent** estimate shows a follow-up hint under its status from 7 days before its last valid day ("Expires in 3 days", "Expires today") and "Expired 2026-12-31" once that day has passed; drafts, won and lost estimates show nothing. The pipeline summary above the list splits the same expired estimates out of "Awaiting reply" ("1 past valid-until (CA$1,050)"), so the pending total does not read as live business, and the part still valid for 7 days or less the same way ("2 valid for 7 days or less (CA$3,150)"), so you know whom to nudge before the prices lapse. The issuer block is a fictional demo company ("Northshore Web Studio (demo)", an example.com address); CAD estimates that charge GST/HST also print its **GST/HST No.**, a fictional demo value ("123456789 RT0001 (demo)"). JPY estimates do not show it.

## Pipeline summary

Above the list, one card per currency shows **won this month** (tax included, by the date the estimate was marked won), what is **awaiting a reply** (sent, not yet decided) and the **win rate** (won ÷ won + lost, so drafts and open quotes do not drag it down). Currencies are never added together. The summary follows the currency filter; the status filter and search only narrow the table. The win date is stored when the status becomes "won" and cleared if it changes back, so editing an old estimate does not move it into this month. API: `GET /api/estimates/summary?currency=CAD|JPY`.

## Long lists: pages and sorting

The list shows **20 estimates a page** with "Showing 21–40 of 310" and Previous / Next. Project, Client, Total and Created sort by clicking the column header (`aria-sort` tells screen readers the order); text columns start A to Z, Total and Created start largest / newest first, and a second click flips it. Sorting by Total groups by currency first, because CA$1,000 and ¥1,000 are not comparable. Any new filter, search or sort starts again on page 1, and if a delete empties the last page the list steps back one page.

API: `GET /api/estimates?sort=created|title|client|total&order=asc|desc&page=2&per_page=20` (at most 100 a page). The body is still a plain array and the match count is in the `X-Total-Count` header, so callers that read the whole list keep working. The `ORDER BY` comes only from a whitelist, `id` breaks ties so no row repeats or goes missing between pages, and anything else gets a 400. Checked with 310 estimates in Chrome and Edge: 20 rows a page, page 2 and the Total sort match the API.

## API errors

Every error response is `{ "error": "<English message>", "code": "<stable code>" }`, for example `{ "error": "title is required (1-200 characters).", "code": "title_required" }`. The screens never show `error`: they look up `code` in the EN / 日本語 dictionary, so the English page never shows Japanese text and the Japanese page never shows English. All 24 codes are listed in [`src/lib/api-errors.ts`](src/lib/api-errors.ts); tests check that each has both translations, that every API route answers in this shape, and that no Japanese text is left in the API code. The AI draft endpoint also sends a `code`, and its message already follows the `lang` in the request.

Older integrations that still call `/api/invoices` (the app's first name for estimates) keep working: `/api/invoices` and `/api/invoices/...` are aliases of the same handlers for every method, answered with `Deprecation: true` and a `Link` to the new path. Old `/invoices/...` pages redirect to `/estimates/...`, and a database file or tables from the old naming are renamed on first start with the data kept.

## English / Japanese

The app opens in **English**. An **EN / 日本語** switch in the header changes every screen at once (list, form, validation messages, AI panel, the printable estimate and money formatting: `CA$1,234` / `1,234 カナダドル`, `¥1,234` / `1,234 円`). The choice is saved in the browser, and anything already typed into the form stays when you switch. A link can name the language too: with `?lang=ja` the list, the new-estimate form and an estimate's pages are served in Japanese by the server (static pages stay static), so nothing switches or moves after loading. The AI draft follows the selected language too: Claude is told the output language, and demo mode has English and Japanese wording for every rule.

| English | 日本語 |
| --- | --- |
| ![Estimate list in English](docs/screenshots/i18n-list-en.png) | ![Estimate list in Japanese](docs/screenshots/i18n-list-ja.png) |

- Code: [`src/lib/i18n.ts`](src/lib/i18n.ts) (one dictionary, typed keys) and [`src/components/LanguageProvider.tsx`](src/components/LanguageProvider.tsx).
- Tests: both languages must have the same keys and placeholders, English text must contain no Japanese, and a scan fails the build if a page or component hard-codes Japanese. [20 browser checks](docs/evidence/i18n-check.cjs) cover the default language, switching, persistence after reload, keeping form input, validation messages, AI drafts in each language, and a CAD estimate from form to list to preview, and the printed estimate (issuer, GST/HST number on CAD only, valid until, payment terms, GST or consumption tax) for a CAD and a JPY estimate in both languages, that a duplicate is named "Copy of …" in English and "[複製] …" in Japanese, the AI draft sources in each language (highlighted phrases, "from:" / "根拠：" labels, hover and keyboard linking), the sample deep links, and that `?lang=ja` pages arrive as Japanese HTML. A unit test also checks that text the server generates in English mode (API errors, AI draft errors and drafts, copy names) contains no Japanese.

## Example scenarios (illustrative)

These are **illustrative scenarios**, written to show how the demo is meant to be used. They are not user studies, quotes or feedback; the people are roles, not real users. Each one matches what demo mode really does with the built-in sample texts.

1. **A freelance web developer turns a client email into an estimate.** They click "Example: English request" (a fictional shop asking for an e-commerce site with Stripe payment, an admin dashboard and about 8 pages) and press **Draft line items**. The form fills with the title "E-commerce site with Stripe checkout", the client "Northwind Trading Inc." and 7 rows in CAD (8 pages, UI design, payment integration, admin dashboard, mobile layout, testing, project management). The side panel lists what the email leaves open: no deadline, no budget, who pays Stripe's fees, hosting and domain, who supplies text and photos. They would typically change the day counts and rates to their own (the demo rates are sample values), then save and print.
2. **A sales rep at a small agency handles a vague request.** They paste a short note like "we keep losing track of customer orders in spreadsheets… maybe an app or a website? Budget is tight". Demo mode cannot see concrete work in it, so it drafts a single "Requirements and hearing" row (3 person-days) and a longer list of points to confirm (budget amount, deadline, page count, hosting, data format, users and roles). They would use that list as the questions for their reply, and keep the one row as a paid discovery step.
3. **A bilingual coordinator works between Japan and Canada.** A Japanese inquiry arrives (the "Inquiry email (JA)" sample: a 5-page corporate site renewal with news updates and 6 months of maintenance). With the UI in English, the draft comes back with English rows priced in CAD and the client name kept as written in Japanese; switching to 日本語 before drafting gives Japanese rows in yen with 10% tax instead. They would typically add a romanised client name for the English copy and check the deadline the email mentions.

## Feedback from real users

**No feedback from real users yet.** If you try the demo, use **"Send feedback (GitHub)"** at the bottom of any page (or in the AI panel). It opens a short public GitHub issue form ([template](.github/ISSUE_TEMPLATE/demo-feedback.yml)): your role, what you tried, which rows you had to edit, and whether you would use it. Please don't include personal or client information. There is no email address and no third-party form service.

## Screens and Main Flow

Create (or AI-draft from an email) → adjust line items and check totals → save → search and edit → change status / duplicate as a draft (the copy is named "Copy of …" in English, "[複製] …" in Japanese) → open the project name to preview and print. Each list row keeps one status control (a colored select, no duplicate badge), one visible action (Edit) and a "…" menu ("More actions for <project>") with Duplicate and Delete. The menu follows the WAI-ARIA menu button pattern (Enter, Space or the arrow keys open it; arrows, Home and End move; Escape returns focus to the button; Tab or a click outside closes it; one menu open at a time), stays on screen at 375 px with 44 px touch targets, and Delete is shown in red and always asks first. Before/after screenshots: [`docs/screenshots/row-actions-2026-12-15/`](docs/screenshots/row-actions-2026-12-15/).

![Estimate list with fictional data](docs/screenshots/desktop-list.png)
![Preview showing totals and status](docs/screenshots/desktop-preview.png)

The printed quote (print media at A4 width, fictional data): a Canadian sample in CAD with GST 5%, the issuer block of a fictional demo studio, "Valid until" (issue date + 30 days) and Net 30 payment terms. Ink rules and one terracotta line, readable in grayscale.

<img src="docs/screenshots/print-estimate.png" width="480" alt="Printed A4 estimate in CAD: fictional issuer, valid-until date, Net 30 terms, line items, GST 5% and the total" />

<details><summary>Line item input on mobile</summary>

<img src="docs/screenshots/mobile-form.png" width="320" alt="Mobile screen with line item fields stacked vertically" />

</details>

## My Role

This is a personal project, so I handled everything from planning to verification.

- **Planning and requirements**: Decided the target users and the problem to solve, and defined requirements with acceptance criteria and explicit non-goals (authentication, multiple users, payments) in the [requirements](docs/requirements.md)
- **Design decisions**: Chose a small setup (SQLite, a single Next.js project, print CSS) and recorded the reasons in a [decision record](docs/adr/001-local-scope.md)
- **Implementation and repair**: Reproduced and fixed the filter/update mismatch, missing note validation, print overflow for long line items, and duplicate saves from repeated clicks on the save button
- **AI feature**: Designed the draft-then-review flow, the structured-output schema, the input/output guardrails and the key-free demo mode
- **Verification**: Wrote the [test plan](docs/test-plan.md) and ran it: 489 unit and integration tests (backend and React components), 75 system tests in Chrome and Edge including accessibility, security and performance, and a read-only check of the deployed demo ([test report](docs/test-report.md))

## Key Decisions

| Decision | Why | How it is checked |
| --- | --- | --- |
| The AI drafts, a person saves | An estimate goes to a client, so a person must read every row before it exists | Nothing is written to the database by the draft endpoint; tests and the live smoke check confirm it |
| English first, with an in-page EN / 日本語 switch and CAD / JPY | The audience is in Canada; the original users were in Japan | Dictionary parity tests, a scan for hard-coded Japanese, browser checks in both languages and both currencies |
| A written test plan with exit criteria, plus a smoke check of the live demo | Green unit tests alone missed a real bug | The live smoke check caught English emails losing their page count; fixed with a regression test |
| No paid API calls for the public demo or for evaluation | Keep the demo free to run and safe to share | Rule-based demo mode, a rate limit on live mode, and an honest "not measured yet" for Claude's output quality |
| Every change passes CI before it merges | Small, safe releases | Type check, 489 tests with a 90% coverage gate, the build, and the system tests in Chrome and Edge |

## Tech Stack

TypeScript / Next.js App Router / React / SQLite (`node:sqlite`) / Anthropic TypeScript SDK + Zod / CSS.

- The UI and the API live in the same Next.js project, so only one process is needed.
- SQLite foreign keys and transactions prevent half-saved estimates and line items.
- Print CSS shares the same layout between the screen and the document, so no separate PDF service is needed.

See the architecture ([English](docs/architecture.md) / [日本語](docs/architecture.ja.md)), the decision records ([ADR 001](docs/adr/001-local-scope.md) / [日本語](docs/adr/001-local-scope.ja.md), [ADR 002: public demo and optional AI](docs/adr/002-public-demo-and-optional-ai.md) / [日本語](docs/adr/002-public-demo-and-optional-ai.ja.md)) and the [design](docs/design.md) (Japanese) for the reasons and constraints.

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

`npm test` copies only the source into a temporary folder and runs against an empty, dedicated database. The existing `data/` folder is not copied. If creating a junction is denied in a restricted Windows environment, see the [test procedure](docs/testing.md) (Japanese).

## Deploy a Demo (Vercel)

1. Import the repository in Vercel and set **Root Directory** to `src`. Next.js and Node.js 24 are detected from `package.json`.
2. Add the environment variable `AI_DEMO_MODE=1` so the public demo never calls the paid API.
3. Deploy. On Vercel the database lives in the function's temporary storage and is seeded with fictional sample estimates. It resets whenever an instance is recycled, which suits a demo; it is not persistent storage.

## Verified Quality

Testing follows a written **[test plan](docs/test-plan.md)** (unit, integration, system and deployed-demo levels; backend, frontend, screens, accessibility, security and performance), and the latest run is in the **[test report](docs/test-report.md)**. What must be true before a change merges (and the check after it) is written in the **[Definition of Done](DEFINITION_OF_DONE.md)**. Latest full run on 2026-12-15 (UTC):

| Level | Result |
| --- | --- |
| Unit + integration | **489 / 489** passed: API routes with SQLite, libraries, and React components (jsdom + Testing Library); line coverage **98.7%** (branch 93.8%) |
| System (Playwright) | **75 / 75** in **Chrome and Edge**: 18 UI flows, 20 English/Japanese, currency, printed-estimate, draft-source, sample deep-link and `?lang=ja` checks, 36 quality checks (incl. the list hero demo, motion, reduced motion, layout stability, axe on the source view and on the deep-linked draft, `?lang=ja` pages at 375 px with no layout shift, and the row "…" menu with real keys, at 375 px and with axe while open), 1 restart check. Both browsers run in CI on every pull request |
| Accessibility | axe-core, WCAG 2.1 A/AA: **0 violations** on every screen in both languages; keyboard-only flow and visible focus checked |
| Lighthouse (desktop, local build) | performance **100** on the list, new-estimate and preview pages; list CLS 0.120 → **0** after this round's fix; accessibility 100 ([details](docs/test-report.md#lighthouse-1380-desktop-preset-local-production-build-in-demo-mode)) |
| Security | security headers, HTML/script in data never runs, SQL-like search text is plain text, oversized input rejected, AI rate limit (429) |
| Performance | with 315 estimates: list API p95 13 ms (Chrome run) / 5 ms (Edge run), list page shown in at most 0.34 s (Chrome) / 0.10 s (Edge); 50 simultaneous saves all correct |

Testing found and fixed two accessibility defects (low-contrast table headers, missing focus ring on line-item inputs); see the report. `npm audit` reported 0 vulnerabilities. GitHub Actions runs the type check, the unit and integration tests with a 90% coverage gate, the production build, and the system tests in Chrome and in Edge (two parallel jobs) on every push to `main` and every pull request. Earlier records: [completion criteria and final review](docs/final-review.md) ([日本語](docs/final-review.ja.md)), [test record](docs/testing.md) (Japanese).

## Limitations and Sources

This is not a production multi-user system. Authentication, CSRF protection, audit logs, Safari and Firefox, physical printers, and multi-instance load testing are not supported or not verified. The AI rate limit counts per server instance; enable live Claude only on a deployment you trust. Demo-mode unit prices are illustrative sample values, not market data. The test plan, test report, local model evaluation, [requirements](docs/requirements.md), [architecture](docs/architecture.md), [decision records](docs/adr/001-local-scope.md) and [final review](docs/final-review.md) are in English (the last four also in Japanese as `*.ja.md`); the other documents in `docs/` (design, operations, sources, test record, repair plan) are in Japanese.

No third-party screenshots or text are reproduced, and all companies in the samples are fictional. See the [sources](docs/sources.md) (Japanese), [requirements](docs/requirements.md), and [operations guide](docs/operations.md) (Japanese) for backup and recovery. Released under the [MIT License](LICENSE).
