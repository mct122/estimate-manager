# Estimate Manager

[日本語](README.ja.md) | English

[![CI](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A personal project for managing project line items, tax, and status in one place, and printing them as A4 estimates. It is designed for the day-to-day work of freelancers and small teams.

## Current Status

This is a local, single-user portfolio project. There is no public demo. All screenshots use fictional data, and no existing SQLite data is included. Authentication, per-user data separation, email sending, and payments are out of scope. Database operations are implemented with SQLite, not mocks.

## Screens and Main Flow

Create → add line items and check totals → save → search and edit → change status / duplicate as a draft → preview and print.

![Estimate list with fictional data](docs/screenshots/desktop-list.png)
![Preview showing totals and status](docs/screenshots/desktop-preview.png)
<details><summary>Line item input on mobile</summary>

<img src="docs/screenshots/mobile-form.png" width="320" alt="Mobile screen with line item fields stacked vertically" />

</details>

## Problem and Scope

Projects, clients, line items, and order status are often tracked in separate spreadsheets. This app brings them into one flow. Starting from my existing personal code, I repaired input validation, data consistency, error display, mobile input, and printing. In particular, I reproduced and fixed a mismatch between filtering and updates, missing type validation for notes, and long line items overflowing the printed page. The investigation and the reasons for each change are documented in the [repair plan](docs/repair-plan.md) and the [test record](docs/testing.md) (Japanese).

## My Role

This is a personal project, so I handled everything from planning to verification.

- **Planning and requirements**: Decided the target users and the problem to solve, and defined six requirements with acceptance criteria and explicit non-goals (authentication, multiple users, payments) in the [requirements](docs/requirements.md)
- **Design decisions**: Chose a small setup (SQLite, a single Next.js project, print CSS) and recorded the reasons in a [decision record](docs/adr/001-local-scope.md)
- **Implementation and repair**: Reproduced and fixed the filter/update mismatch, missing note validation, print overflow for long line items, and duplicate saves from repeated clicks on the save button
- **Verification**: Ran 81 API tests, 16 UI checks in Chrome, and a data check after restarting the app, and summarized them as [completion criteria](docs/final-review.md)
- **Use of AI**: Used AI assistants for code, documentation, and verification work, while deciding the requirements and acceptance criteria and judging completion myself

## Tech Stack

TypeScript / Next.js App Router / React / SQLite (`node:sqlite`) / CSS.

- The UI and the API live in the same Next.js project, so only one local process is needed.
- SQLite foreign keys and transactions prevent half-saved estimates and line items.
- Print CSS shares the same layout between the screen and the document, so no separate PDF service is needed.

See the [architecture](docs/architecture.md), [design](docs/design.md), and [decision record](docs/adr/001-local-scope.md) for the reasons and constraints (Japanese).

## Run and Verify

Requires Node.js 24 and npm. Verified with Node.js 24.12.0 / npm 11.6.2. No environment variables are needed.

```powershell
cd src
npm ci
npm run dev -- --port 3107
```

Open `http://127.0.0.1:3107`. On the first API call, `src/data/invoices.db` is created. Use "新規作成" (New) to enter a fictional project. Do not expose the app to the internet or a shared network.

```powershell
# Run inside src. Stop the dev server before building.
npm run typecheck
npm test
npm run build
npm run test:browser
npm run start -- --port 3107
```

`npm test` copies only the source into a temporary folder and runs against an empty, dedicated database. The existing `data/` folder is not copied. Do not run the test files directly. If creating a junction is denied in a restricted Windows environment, see the [test procedure](docs/testing.md).

## Verified Quality

The latest full run was on 2026-12-13 (UTC), after updating Next.js to 15.5.29: a clean install, type check, production build, **81** API tests, **16** UI checks in Chrome, and **1** restart check against a separate app process all passed, and `npm audit` reported 0 vulnerabilities. In the final review on 2026-10-15 (UTC), a one-page A4 estimate with long line items and a 60-row, three-page estimate were also rendered to images, and every page was checked. GitHub Actions also runs the type check, API tests, and production build on every push to `main` and on every pull request. Browser checks are run locally. See the [completion criteria and final review](docs/final-review.md) and the [test record](docs/testing.md).

## Limitations and Sources

This is not a production multi-user system. Authentication, CSRF protection, audit logs, cloud operations, real-device Safari, physical printers, and load testing are not supported or not verified. The documents in `docs/` are in Japanese only. AI assistants were used for code, documentation, and verification. Earlier auto-generated completion reports are not treated as evidence of current behavior.

No third-party screenshots or text are reproduced. See the [sources](docs/sources.md), [requirements](docs/requirements.md), and [operations guide](docs/operations.md) for backup and recovery. Released under the [MIT License](LICENSE).
