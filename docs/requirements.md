# Requirements (current)

English | [日本語](requirements.ja.md)

Estimate Manager is a single-user estimate (quote) tool for freelancers and small teams. It runs locally, and as a public demo on Vercel with fictional data. This page lists what the app must do, how each requirement is accepted, and what is deliberately out of scope. It describes the app as it is in the code today; the tests that check it are listed in the [test plan](test-plan.md).

## Functional requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| REQ-001 | Create an estimate | Project name, client name and at least one line item are validated, and the estimate is saved with status `draft`. On a validation or network error the form keeps everything that was typed. Repeated clicks on Save create only one estimate. |
| REQ-002 | List and search | Filters are combined with AND: client name (partial text match), status, and currency (All / CAD / JPY). A stale response never overwrites a newer one. "No matches" and "could not load" are shown differently. 20 estimates a page; Project, Client, Total and Created sort by column header (Total groups by currency first). API: `GET /api/estimates` with `client_name`, `status`, `currency`, `sort`, `order`, `page`, `per_page` (at most 100); the match count is in `X-Total-Count`. |
| REQ-003 | Edit and delete | Totals are recalculated and the estimate and its line items are updated in one transaction. A normal edit never changes the status. Delete asks for confirmation first, and the line items are removed with the estimate (CASCADE). |
| REQ-004 | Preview and print | The detail page and `/estimates/[id]/preview` print on A4 with 20 mm margins. Buttons and navigation are hidden in print, and long text wraps instead of overflowing. The printed estimate shows the fictional issuer block ("Northshore Web Studio (demo)", an example.com address), the issue date, "Valid until", payment terms, line items, the tax lines and the total. CAD estimates also print the demo GST/HST number "123456789 RT0001 (demo)"; JPY estimates do not. Amounts and tax lines follow the estimate's currency; labels follow the UI language. |
| REQ-005 | Duplicate | The copy's title is prefixed in the UI language, `Copy of ` in English and `[複製] ` in Japanese, and cut to 200 UTF-16 units. The screens send the language in the request body (`{ "lang": "en" \| "ja" }`); only `ja` gives `[複製] `; a request with no body or an unknown language gets `Copy of `. It is saved as a new `draft` with the same client, currency, tax rates, notes, validity, payment terms and line items. The original is not changed. |
| REQ-006 | Status | An estimate can move freely between `draft`, `sent`, `won` and `lost` (`PATCH /api/estimates/[id]/status`). A row that no longer matches the current list filters drops out of the table. The time it became `won` is stored and cleared if it changes back. |
| REQ-007 | Currencies and tax | Each estimate has its own currency: CAD or JPY. A new estimate starts in CAD with 5% GST in the English UI, and in JPY with 10% consumption tax in the Japanese UI. CAD estimates may add a second line for BC PST (default 0%). Amounts are whole dollars or yen; there is no exchange-rate conversion and currencies are never added together. |
| REQ-008 | Validity and payment terms | Each estimate stores a validity period in days (default 30, 1-365) and payment terms (default Net 30 for CAD, end of the following month for JPY; due on receipt, Net 15, Net 45 and Net 60 are also allowed). "Valid until" is the issue date plus the days. Payment terms are stored as a code and printed in the page language. |
| REQ-009 | Pipeline summary | Above the list, one card per currency shows won this month, awaiting reply (sent) and win rate (won ÷ (won + lost)). It follows the currency filter only. API: `GET /api/estimates/summary`. |
| REQ-010 | AI draft with human review | On the new-estimate form, pasted free text (at most 8,000 characters) is turned into a title, client name, line items and points to confirm. Three modes: **demo** (rule-based, no network; the default without an API key, forced by `AI_DEMO_MODE=1`), **local model** (`AI_PROVIDER=ollama`, any OpenAI-compatible server) and **Claude** (`ANTHROPIC_API_KEY`). The UI shows which mode is active. The draft only fills the form: nothing is saved until a person reviews it and presses Save. Drafts are clamped to what the form accepts (at most 30 rows). Live Claude calls are rate-limited per client (default 10 a minute, 429 with `Retry-After`). Refusals, model errors and unreadable replies return a clear error instead of a broken form. |
| REQ-011 | English and Japanese | The app opens in English; an EN / 日本語 switch changes every screen, the printed estimate and money formatting, and is remembered in the browser. Text already typed stays when switching. API errors return a stable `code` that the screens translate, so neither language shows the other's text. The AI draft follows the selected language. |
| REQ-012 | Legacy API alias | `/api/invoices` and `/api/invoices/...` (the app's first name) work as aliases of `/api/estimates` for every method and answer with `Deprecation: true` and a `Link` to the new path. Old `/invoices/...` pages redirect to `/estimates/...`. A database file or tables from the old naming are renamed on first start with the data kept. |
| REQ-013 | Storage and demo data | Data is stored in SQLite (`node:sqlite`): `src/data/estimates.db` locally, or `DATA_DIR`. On Vercel the database lives in the instance's temp folder, is seeded with fictional sample estimates, and resets when the instance is recycled. The public demo runs in demo mode (`AI_DEMO_MODE=1`) and never calls a paid API. |
| REQ-014 | Where each drafted row came from | After a draft is applied, the AI panel shows the text that was sent (trimmed) in place of the text field, in a box of the same size, with the phrases behind each row highlighted (soft terracotta fill and underline). The side panel lists each drafted row with visible text "from: “…”" or "no exact source in the text". Rows and phrases are linked both ways: hovering or focusing a row highlights its phrases, and hovering or focusing a phrase highlights its rows. Rows and phrases are keyboard focusable, and each phrase is described by its rows (`aria-describedby`). The draft API returns `sources`: for each row, character ranges into the trimmed text. Demo mode returns the ranges of the keywords that produced the row. Claude and the local model return an exact quote per row (`source_quotes`), which the server finds in the text (exact, then case-insensitive); a quote that is not found is dropped, never guessed. The server checks every range (whole numbers inside the text, not empty, at most 300 characters, not splitting an emoji, at most 5 per row). Highlight changes take at most 300 ms and are instant with reduced motion; the page layout does not move, and axe reports 0 violations in both languages. "Edit text" returns to the text field. |

## Validation rules

- Project name and client name: strings, not blank, each at most 200 UTF-16 units (trimmed before saving).
- Line item description: string, not blank, at most 500 UTF-16 units.
- Quantity: safe integer, 1 or more. Unit price: safe integer, 0 or more (whole dollars or yen).
- Currency: `CAD` or `JPY` (JPY when omitted). Tax rate (GST or consumption tax): finite number, 0-100. PST rate: finite number, 0-100 (0 when omitted).
- Validity: safe integer, 1-365 days. Payment terms: one of `due_on_receipt`, `net15`, `net30`, `net45`, `net60`, `month_end_next`. On update, an omitted value keeps the saved one.
- Notes: optional string (omitted or `null` is treated as empty).
- Any row amount, the subtotal or the total outside JavaScript's safe integer range is rejected.
- Each tax line is `Math.round(subtotal × rate / 100)`, rounded on its own as printed; the total is subtotal + tax + PST.
- Errors are `{ "error": "<English message>", "code": "<stable code>" }`. Invalid JSON or input returns 400, an unknown or malformed ID returns 404, and a database failure returns 500. The AI draft endpoint also uses 429 (rate limit), 422 (refusal) and 502 (model error).

## Non-goals

These are out of scope on purpose and are not implemented:

- Authentication, user accounts, multiple users, per-user data ownership or sharing permissions, CSRF protection and audit logs.
- Payments, sending estimates by email, converting estimates into invoices, and tax filing or e-invoicing compliance. The printed estimate is a quote; the issuer and GST/HST number are fictional demo values.
- Exchange-rate conversion, currencies other than CAD and JPY, and taxes other than GST, BC PST and Japanese consumption tax.
- Persistent storage on the public demo, backups on the demo, and multi-instance deployment (the AI rate limit counts per server instance).
- Guaranteeing the quality of AI drafts or market accuracy of demo-mode prices; the person reviewing the draft is responsible for what is saved.
- Verified support for Safari, Firefox and physical printers (Chrome and Edge are tested).

## To define before any public, multi-user service

Authentication method, per-user data ownership, sharing permissions, CSRF, usage limits, backup operations, a logging policy for personal data, and the hosting environment. The earlier performance targets (p95 200 ms, 10 concurrent users) have not been measured and are not claimed as met.

## Changes since the original

The original requirements (Japanese, written for the local repair round) covered only REQ-001 to REQ-006 for a local, yen-only app. Updated to match the current code:

- Amounts are whole units of the estimate's currency (CAD or JPY), not only yen; PST was added as an optional second tax line.
- REQ-002 now includes the currency filter, paging and sorting; REQ-004 includes the issuer block, valid-until, payment terms and the demo GST/HST number; REQ-005 lists what the copy keeps and that its title prefix follows the UI language (`Copy of ` in English; before this change English users also got `[複製] `); REQ-006 records the won date.
- Added REQ-007 to REQ-013 (currencies, validity and payment terms, summary, AI draft with human review, English/Japanese, legacy `/api/invoices` alias, SQLite storage and the resetting Vercel demo).
- Added validation rules for currency, PST, validity and payment terms, and the error response shape.
- Added REQ-014 (where each drafted row came from: highlighted source phrases linked to the rows), a new feature after the original.
- Added an explicit non-goals section. The scope is no longer "local only": a public demo exists, but it remains a single-user, resettable sandbox.
