# Local model evaluation (free, measured once, n = 5)

This is one run of the app's own local-model drafter (`AI_PROVIDER=ollama`, `src/lib/ai-estimate.ts`) on **5 fictional client emails**, scored against line items written by hand before the run. It is a small, honest sample to see whether a free model on an ordinary laptop is usable as a starting point. It says nothing about Claude (not used here) and is too small for general claims.

- Emails, expected items and tolerances: [`evidence/local-model-eval/emails.json`](evidence/local-model-eval/emails.json)
- Script: [`evidence/local-model-eval.mts`](evidence/local-model-eval.mts) (`cd src && node --import tsx ../docs/evidence/local-model-eval.mts`)
- Raw model output per email: `evidence/local-model-eval/raw-<id>.json`; scored results: [`results.json`](evidence/local-model-eval/results.json)

## Setup

| | |
| --- | --- |
| Hardware | Intel Core i7-1280P, 32 GB RAM, **CPU only, no GPU** |
| Runtime | Ollama 0.40.22, OpenAI-compatible endpoint `http://localhost:11434/v1/chat/completions`, streaming |
| Model | `qwen2.5:7b-instruct`, Q4_K_M quantisation (7.6 B parameters), Apache-2.0 licence, local weights (no cloud model) |
| Request | the app's own system prompt and `<request>` wrapping, JSON-schema output (`response_format: json_schema`), temperature 0 |
| Validation | the same Zod schema and `sanitizeDraft` as the Claude path; nothing was retried or hand-fixed |
| Cost | free: everything ran on this PC |

Wall-clock time is measured around one `draftEstimate` call (request sent → validated draft), including prompt processing. Other programs on the PC were not stopped, so times are indicative only.

## Rules used to write the expected items (decided before the run)

1. **Stated counts are exact.** Pages, banners, months or hours named in the email must appear with that number (e.g. 6 pages, 3 banners, 12 months).
2. **Unstated effort is a range.** Work with no stated size (design, development, testing) is expected in person-days within a wide sane range written per item (e.g. design 1–15 days).
3. **Project work includes testing and project management.** Every build project (emails 1, 2, 5) expects a testing/QA row and a project-management row. Design-only and maintenance-only requests expect a direction/management row but no testing row.
4. **Maintenance takeovers need an initial review.** Taking over a site from another company (email 3) expects a one-off handover/review row.
5. **Do not price work the client said they will do.** Email 4 says coding is done in-house, so a coding row is unwanted.
6. **A vague request expects discovery first** (email 5) and at least 3 points to confirm.

## What "match" and "needs editing" mean

- **Found**: a drafted row whose description contains one of the expected item's keywords (English or Japanese). Matching is greedy, in the order of the expected list, and one drafted row can satisfy only one expected item.
- **Matched**: found **and** the quantity is within the item's tolerance (exact for stated counts, the written range otherwise).
- **Price in range**: the unit price lies in the item's stated sane range (CAD 100–1,500 or 400–1,500 per unit for the English emails; per-item yen ranges for the Japanese ones). Prices are judged only for being sane, not against a "right" price.
- **Rows that would need editing** = expected items not found (to add) + found rows with quantity or price out of range (to change) + drafted rows that match nothing (to remove or review).

The keyword match is mechanical, so the table below is followed by a manual review of each draft.

## Results (2026-12-14, one complete run)

Mechanical score, exactly as the script computes it from the rules above:

| # | Email (fictional) | Wall-clock | First token | Expected items matched | Prices in range | Rows that would need editing (add / change / remove-or-review) |
| --- | --- | ---: | ---: | :---: | :---: | --- |
| 1 | Web site, 6 pages + contact form (EN, CAD) | 135.5 s | 80.0 s | **5 / 5** | 5 / 5 | **1** (0 / 0 / 1) |
| 2 | App feature: booking in an existing app (EN, CAD) | 280.3 s | 237.6 s | **5 / 6** | 5 / 5 | **1** (1 / 0 / 0) |
| 3 | WordPress maintenance takeover, 12 months (JA, JPY) | 219.6 s | 163.4 s | **2 / 3** | 2 / 2 | **3** (1 / 0 / 2) |
| 4 | Design only: 1 LP + 3 banners (JA, JPY) | 94.5 s | 50.0 s | **2 / 3** | 2 / 2 | **2** (1 / 0 / 1) |
| 5 | Vague request, "app or website?" (EN, CAD) | 186.6 s | 128.7 s | **4 / 5** | 5 / 5 | **4** (0 / 1 / 3) |
| | **Total** | 916.5 s (median 186.6 s) | | **18 / 22** | 19 / 19 | **11** |

All 5 replies were valid JSON that passed the schema; none was refused or failed.

### Manual review of each draft (same raw outputs)

The keyword matcher is mechanical. Reading the drafts by hand changes two cells, in opposite directions:

1. **Web site.** Good structure: design, 6-page frontend, contact form, testing, PM, all in person-days at CA$800. It added "Maintenance for 3 months" that the email never asked for (remove). Title and client name correct.
2. **App feature.** Booking UI, admin + backend in one row, push notifications via Firebase, testing, PM. The separate "backend" item is merged into the admin row, which a person could reasonably accept. Client name correct.
3. **Maintenance.** The scorer is too kind here. The "minor fixes" row has quantity 24 labelled **person-days** at ¥90,000, i.e. ¥2.16 M for what the email calls about 2 hours a month; a person must change it (24 hours, an hourly rate). The update/backup row duplicates the monthly maintenance row, there is no handover/review row, and **the client name stated in the email ("架空商事") was left empty**. Manually: 1 / 3 matched, about 4 rows to edit plus the client name.
4. **Design only.** Correctly priced only the LP design (1 page) and 3 banners and, as asked, **no coding row**. It added a meaningless "合計" (total) row at ¥0 (remove), no direction row, and left the stated client name ("架空食品株式会社") empty.
5. **Vague.** The scorer is too strict here: its greedy keywords mapped "UI design" to "Database Design" and the short keyword "pm" matched inside "Development". Read by hand, all 5 expected items are present with sane sizes (requirements 5 d, UI design 5 screens, backend 10 d + frontend 10 d, testing 5 d, PM 5 d), plus an unrequested 6-month maintenance row. Manually: 5 / 5 matched, 1 row to remove. Its 4 assumptions are statements ("will be completed within 3 months") rather than questions, and none asks for the budget the email calls tight.

Manually, then: **18 / 22** expected items usable as drafted (5, 5, 1, 2, 5), and about **9 rows** to add, change or remove across 5 emails, plus 2 empty client names. Every English row used the same CA$800 a day, so prices were "sane" mostly because the range was wide; per-row rate differences were not attempted by the model.

### Observations

- **Speed:** 1.5 to 4.7 minutes per email on this CPU-only laptop, most of it before the first token (prompt processing of the long system prompt + JSON schema). Usable for an occasional draft in the background, not for an interactive demo.
- **Variance:** an earlier, interrupted run of the same code on the same emails took 68.1 s, 99.7 s and 192.5 s for emails 1–3 (with the same row counts), so times vary by about 2× with whatever else the laptop is doing.
- **A defect this measurement found:** in that earlier run, email 4 failed after **303.8 s** with `UND_ERR_HEADERS_TIMEOUT`. Node's built-in `fetch` stops waiting when response headers take more than 300 s, and a streaming Ollama reply sends headers only with the first token (email 2 above needed 237.6 s). So the configured 600 s timeout was never reached. The local provider now posts with `node:http` (`postWithoutHeaderTimeout` in `src/lib/ai-estimate.ts`), where only `OLLAMA_TIMEOUT_MS` ends the wait; a unit test covers late headers. The run above is the complete run after that fix.
- **Strengths:** always valid JSON thanks to schema-constrained output; respected "coding is in-house"; read stated counts (6 pages, 1 LP, 3 banners, 12 months) correctly.
- **Weaknesses:** adds unrequested maintenance rows, misses stated client names in Japanese, one unit mix-up with a large price impact, a junk "total" row, and assumptions that state guesses instead of asking.

### Limits

n = 5, one run, one small model, fictional emails written by the same person who wrote the expected items and the rules. This is a smoke test of usefulness, not a benchmark, and it is **not** a measurement of Claude.
