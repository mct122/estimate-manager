# Architecture

[日本語](architecture.ja.md) | English

```mermaid
flowchart LR
    UI[React screens: list, EstimateForm, AI draft panel, printable estimate] --> API[Next.js Route Handlers /api/estimates]
    Legacy[/api/invoices legacy alias/] -. rewrite .-> API
    API --> Validation[Input validation]
    API --> DB[(SQLite estimates.db)]
    UI --> Draft[POST /api/estimates/draft]
    Draft --> Demo[Demo: rule-based, in process]
    Draft -. ANTHROPIC_API_KEY .-> Claude[Claude API]
    Draft -. AI_PROVIDER=ollama .-> Local[OpenAI-compatible local model]
    UI --> Print[Print CSS and browser printing]
```

## Code layout

The app root is `src/`, a single Next.js (App Router) project that serves both the screens and the API.

- Screens: `app/page.tsx` (list, pipeline summary, paging), `app/estimates/new/page.tsx` and `app/estimates/[id]/edit/page.tsx` (both use `components/EstimateForm.tsx`), `app/estimates/new/sample/[slug]/page.tsx` (one prerendered page per sample request; `/estimates/new?sample=<slug>` is rewritten to it in `next.config.ts`, the sample text is in the HTML, and demo mode drafts it on load while live modes wait for the button; `?sample=<slug>&lang=ja` goes to `.../sample/<slug>/ja`, which the root layout renders in Japanese on the server; `?lang=en|ja` picks the language on any page; `?lang=ja` on `/`, `/estimates/<id or new>` and an estimate's `edit` / `preview` is rewritten to a Japanese variant with a trailing `ja` segment (`app/ja/page.tsx`, `app/estimates/new/ja/page.tsx`, `app/estimates/[id]/ja/page.tsx`, `.../edit/ja`, `.../preview/ja`, each re-exporting the page), which the root layout also renders in Japanese on the server (`routeLang`)), `app/estimates/[id]/page.tsx` (printable estimate; `app/estimates/[id]/preview/page.tsx` re-exports it). The EN / 日本語 switch and its dictionaries are in `components/LanguageProvider.tsx` and `lib/i18n.ts`.
- API: `app/api/estimates/route.ts` (list with filters, sort and paging; create), `app/api/estimates/[id]/route.ts` (get, replace, delete), `[id]/status/route.ts`, `[id]/duplicate/route.ts`, `summary/route.ts` (pipeline summary per currency) and `draft/route.ts` (AI draft).
- Shared logic: `lib/estimate-validation.ts` (used by the API and by the form before it sends), `lib/currency.ts` (CAD/JPY formatting and tax lines), `lib/estimate-terms.ts` (validity period and payment terms), `lib/api-errors.ts` (stable error codes), `lib/list-query.ts`, `lib/summary.ts`, `lib/security-headers.ts`.

## Data

- `lib/db.ts` opens the database lazily on the first API call, never while modules load during the build. It sets WAL, foreign keys and `busy_timeout=5000`, and caches the connection once setup has finished.
- Location: `DATA_DIR` if set; otherwise `process.cwd()/data/estimates.db` (normally `src/data/`) when run locally; on Vercel (`VERCEL` set) it is `os.tmpdir()/estimate-manager/estimates.db`. The Vercel database is temporary: it is seeded with fictional samples (`lib/sample-data.ts`, also with `SEED_SAMPLE_DATA=1` locally) and is lost whenever the instance is recycled. It is a demo store, not persistent storage.
- Tables: `estimates` one-to-many `estimate_items` (deletes cascade). Columns on `estimates` include `currency` (JPY/CAD), `tax_rate`, `pst_rate`, `valid_days`, `payment_terms`, `total_amount` and `won_at`, with `CHECK` constraints. Create, update and duplicate run inside BEGIN/COMMIT and ROLLBACK on failure.
- Migrations run on startup in `lib/db.ts`: an old `invoices.db` file and `invoices` / `invoice_items` tables are renamed, and newer columns are added to older databases (`addCurrencyColumn`, `addPstColumn`, `addWonAtColumn`, `addTermsColumns`).

## AI draft (optional)

`POST /api/estimates/draft` (`app/api/estimates/draft/route.ts`) turns pasted text into a draft that fills the form. It never writes to the database; a person reviews and saves. `GET` on the same path returns the active mode for the panel label. The mode is chosen in `resolveMode` (`lib/ai-estimate.ts`), in this order:

| Mode | Chosen when | Where it runs |
| --- | --- | --- |
| Demo (rule-based) | `AI_DEMO_MODE=1`, or no other provider configured | In the Next.js process (`lib/demo-drafter.ts`): no network, no key, no cost. The public demo sets `AI_DEMO_MODE=1` |
| Local model | `AI_PROVIDER=ollama` | Any OpenAI-compatible server, by default Ollama at `http://localhost:11434/v1` with `qwen2.5:7b-instruct` (`OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS`, default 600 s). Called with `node:http`/`node:https` so a slow CPU-only model is not cut off by a fixed header timeout |
| Claude | `ANTHROPIC_API_KEY` is set | Anthropic API via `@anthropic-ai/sdk` with structured output (`ANTHROPIC_MODEL` to override the default). Only this mode is rate limited (`lib/rate-limit.ts`, `AI_RATE_LIMIT_PER_MINUTE`, default 10 per client per minute, in memory per instance) |

All three return the same shape, checked by the same Zod schema and `sanitizeDraft`, in the requested language and currency. All variables are listed in `src/.env.example`.

## Legacy "invoice" paths

The app was renamed from invoices to estimates. `next.config.ts` rewrites `/api/invoices` and `/api/invoices/:path*` to the estimate handlers (every method) and adds `Deprecation: true` and a `Link` to `/api/estimates`; old `/invoices/:path*` pages redirect permanently to `/estimates/:path*`.

## Printed estimate

`app/estimates/[id]/page.tsx` renders the document and `app/globals.css` (`@media print`, `@page { size: A4; margin: 20mm }`) hides the controls. Fields: title, a fictional issuer block (`issuer.*` keys in `lib/i18n.ts`), estimate number, issue date (UTC date of `created_at`), "Valid until" (issue date + `valid_days`, returned by the API as `valid_until`), client, project, payment terms (`terms.<code>`), the "Total (tax included)" box, line items, subtotal, GST (CAD) or tax / consumption tax (JPY), optional BC PST (CAD), total and notes. Amounts use the estimate's own currency; labels follow the page language.

## Scope

There is no authentication, email or payment. It is a single-user tool; the public demo is a shared, resettable sandbox. See [ADR 001](adr/001-local-scope.md) and [ADR 002](adr/002-public-demo-and-optional-ai.md).
