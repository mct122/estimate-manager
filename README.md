# Estimate Manager

[日本語](README.ja.md) | English

[![CI](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml) ![API tests](https://img.shields.io/badge/API%20tests-114%20passing-brightgreen) ![Coverage](https://img.shields.io/badge/server%20line%20coverage-95.7%25-brightgreen) ![Browser checks](https://img.shields.io/badge/browser%20checks-16%2F16%20%2B%203%20AI-brightgreen) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An estimate (見積書) tool for freelancers and small teams: line items, tax, order status and A4 printing in one place, plus an **AI draft** that turns a client email into estimate line items with Claude.

**Live demo: https://estimate-manager-demo.vercel.app** (demo mode with fictional sample data; it resets from time to time)

## Case Study: a sales problem I hit and solved myself

**The problem.** Before becoming an engineer I led a sales team. Every new inquiry meant reading the client's email, working out what was actually being asked for, and retyping it as an estimate: project name, client name, and one row per work item with a quantity and a unit price. The judgment was the valuable part; the retyping was not, and it was where mistakes crept in.

**What I built.** A focused estimate app first (validated input, safe totals, status tracking, print-ready A4), then an AI draft on top of it: paste the inquiry, press one button, and the form fills with a title, the client's name and priced line items. A list of points to confirm with the client ("deadline is end of March, check capacity") appears next to it. Nothing is saved until the salesperson has reviewed it and pressed Save: the AI drafts, the human decides.

**What I measured** (demo mode, production build, Google Chrome via Playwright, 2026-12-13; script: [`docs/evidence/ai-draft-check.cjs`](docs/evidence/ai-draft-check.cjs), raw results: [`ai-draft-results.json`](docs/evidence/ai-draft-results.json)):

| Sample request | Line items drafted | Form fields filled | Characters no longer typed by hand | Click to filled form |
|---|---|---|---|---|
| Japanese inquiry email (196 chars) | 6 | 20 | 137 | 80 ms |
| Internal app requirements (116 chars) | 7 | 22 | 145 | 78 ms |
| English request (173 chars) | 7 | 23 | 157 | 64 ms |

In all three, the drafted estimate saved through the normal form; in the one request that named no client, the only edit was typing the client name. These numbers are for the rule-based demo mode. Latency with the live Claude API was not measured, because the public demo intentionally never calls the paid API.

**Next, with real users:** time the whole "email in, estimate sent" task before and after, and track how many drafted rows salespeople change before saving.

## AI Draft (Claude)

![AI draft filling the estimate form from a client email](docs/screenshots/ai-draft.png)

- **Live mode**: set `ANTHROPIC_API_KEY` and the server calls Claude (`claude-opus-5-5` by default, override with `ANTHROPIC_MODEL`) through the official TypeScript SDK with **structured outputs** (a Zod schema), so the reply is always parseable JSON. Server-side refusal fallbacks are enabled.
- **Demo mode** (default without a key, or forced with `AI_DEMO_MODE=1`): a deterministic, rule-based drafter runs instead, with no network and no secrets, and the UI labels it "デモモード". The public demo uses this mode, so it never spends API credits.
- **Guardrails**: the email is passed to Claude as data inside `<request>` tags, not as instructions. Every draft (from Claude or demo mode) is clamped to what the form accepts: whole-number quantities ≥ 1, prices ≥ 0, text within column limits, at most 30 rows. API errors, refusals and unparseable replies return clear messages (502/422) instead of a broken form.
- Code: [`src/lib/ai-estimate.ts`](src/lib/ai-estimate.ts), [`src/lib/demo-drafter.ts`](src/lib/demo-drafter.ts), [`src/app/api/estimates/draft/route.ts`](src/app/api/estimates/draft/route.ts). Tests use a fake SDK client, so CI needs no key.

## Screens and Main Flow

Create (or AI-draft from an email) → adjust line items and check totals → save → search and edit → change status / duplicate as a draft → preview and print.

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
- **Verification**: 114 API and unit tests, 16 UI checks in Chrome plus the AI draft check, and a data check after restarting the app ([completion criteria](docs/final-review.md))
- **Use of AI**: Used AI assistants for code, documentation, and verification work, while deciding the requirements and acceptance criteria and judging completion myself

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

Open `http://127.0.0.1:3107`. On the first API call, `src/data/invoices.db` is created. Set `SEED_SAMPLE_DATA=1` to start with fictional sample estimates, and `ANTHROPIC_API_KEY` (in `src/.env.local`, never committed) to use live Claude.

```powershell
# Run inside src. Stop the dev server before building.
npm run typecheck
npm run test:coverage   # API + unit tests; fails under 90% server line coverage
npm run build
npm run test:browser
```

`npm test` copies only the source into a temporary folder and runs against an empty, dedicated database. The existing `data/` folder is not copied. If creating a junction is denied in a restricted Windows environment, see the [test procedure](docs/testing.md).

## Deploy a Demo (Vercel)

1. Import the repository in Vercel and set **Root Directory** to `src`. Next.js and Node.js 24 are detected from `package.json`.
2. Add the environment variable `AI_DEMO_MODE=1` so the public demo never calls the paid API.
3. Deploy. On Vercel the database lives in the function's temporary storage and is seeded with fictional sample estimates. It resets whenever an instance is recycled, which suits a demo; it is not persistent storage.

## Verified Quality

Latest full run on 2026-12-13 (UTC): clean install, type check, production build, **114** API and unit tests with **95.7%** line coverage of the server code (`lib/` and API routes; branch 89.4%), **16** UI checks in Chrome, the **3**-sample AI draft check, and **1** restart check all passed. `npm audit` reported 0 vulnerabilities. GitHub Actions runs the type check, the tests with the coverage threshold, and the production build on every push to `main` and every pull request. Browser checks run locally. See the [completion criteria and final review](docs/final-review.md) and the [test record](docs/testing.md).

## Limitations and Sources

This is not a production multi-user system. Authentication, CSRF protection, rate limiting of the AI endpoint, audit logs, real-device Safari, physical printers, and load testing are not supported or not verified; enable live Claude only on a deployment you trust. Demo-mode unit prices are illustrative sample values, not market data. The documents in `docs/` are in Japanese only.

No third-party screenshots or text are reproduced, and all companies in the samples are fictional. See the [sources](docs/sources.md), [requirements](docs/requirements.md), and [operations guide](docs/operations.md) for backup and recovery. Released under the [MIT License](LICENSE).
