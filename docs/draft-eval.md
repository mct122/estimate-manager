# AI draft quality: 20 fictional emails, local model (n = 20)

This measures how good the drafted line items are, field by field, on **20 fictional client emails** (10 English, 10 Japanese; CAD and JPY), using the app's own local-model path. It extends the earlier 5-email smoke test ([local-model-eval.md](local-model-eval.md)) with more emails, written labels per field and a unit-tested scorer.

**What is not tested here: the live Claude path.** Claude is a paid API and this project never calls it in tests, CI or evaluations. Everything below is a small free model on a laptop, and says nothing about Claude's quality.

## Method

1. **Emails and labels first.** The 20 emails ([`eval/draft/emails/`](../eval/draft/emails/)) and their labels ([`eval/draft/labels.json`](../eval/draft/labels.json)) were written and committed in their own commit before any model run, so the labels could not be tuned to the output. All names are fictional. The emails vary on purpose: very short, messy lowercase with typos, multi-item lists, ambiguous requests ("app or web?"), stated and unstated quantities, things the client excludes ("we have a logo", "we translate ourselves"), English emails priced in JPY and Japanese emails priced in CAD.
2. **Labels per email**: the expected line items (keywords to find the row); the units a reviewer would accept for each, with the quantity (exact, bounded, or not stated) and a sane unit-price range in the email's currency; optional rows that are reasonable additions (testing, project management, design, ...); and rows that must not appear (work the email excludes). 51 expected items in total.
3. **Run** ([`src/scripts/draft-eval/run.mts`](../src/scripts/draft-eval/run.mts)): each email goes through `draftEstimate` in [`src/lib/ai-estimate.ts`](../src/lib/ai-estimate.ts) with `AI_PROVIDER=ollama`, unchanged: the same system prompt, `<request>` wrapping, JSON-schema output, `temperature: 0` and validation as the app. The app sets no seed, so none was added. The output language is the email's language and the currency is the label's. Nothing was retried or hand-fixed. Raw model text and the sanitised draft per email: [`eval/draft/results/raw/`](../eval/draft/results/raw/); model, digest and timings: [`run.json`](../eval/draft/results/run.json).
4. **Score** ([`src/scripts/draft-eval/score.ts`](../src/scripts/draft-eval/score.ts), report: [`report.mts`](../src/scripts/draft-eval/report.mts), 13 unit tests in [`draft-eval-score.test.ts`](../src/__tests__/scripts/draft-eval-score.test.ts)); output: [`scores.json`](../eval/draft/results/scores.json).

```
cd src
node --import tsx scripts/draft-eval/run.mts      # needs local Ollama; refuses cloud models and non-local hosts
node --import tsx scripts/draft-eval/report.mts   # scores the saved raw drafts; no model call
```

### Scoring rules

- **Found** (recall): an expected item is found when a drafted row contains one of its keywords (case-insensitive; English keywords must start a word; `a+b` needs both). Rows and items are paired by maximum bipartite matching, one row per item, so a broad keyword cannot take the only row a narrower item could use.
- **Unit right**: the unit read from the row (the last bracket first, e.g. "(person-days)", "（人日）", "（3案）", then the whole text) is one of the item's accepted units. Recognised units: hour, day, month, page, screen, and countable units (articles, banners, 枚, 案, 一式, ...).
- **Quantity right**: the quantity fits the accepted reading for that unit; when the unit is missing or wrong, the item's main reading is used. Items whose quantity the email does not state are not scored for quantity.
- **Price in range**: the unit price is inside that reading's sane range (by default CA$400–1,500 or ¥40,000–120,000 per person-day, CA$50–200 or ¥4,000–15,000 per hour, CA$100–1,500 or ¥5,000–150,000 per month, and per-item ranges for pages, screens and countable units). It judges sanity, not a "right" price.
- **Other rows**: a row that matches nothing expected is *must-not-appear* if it hits an excluded item, *split* if it also fits an already-found expected item (e.g. one row per page), *optional* if it is a reasonable addition, otherwise **unrequested** (counted as extra/hallucinated).

## Setup

| | |
| --- | --- |
| Date | 2026-12-15, one complete run |
| Hardware | Intel Core i7-1280P, 32 GB RAM, CPU only, no GPU; another job on the PC was also using Ollama at times |
| Runtime | Ollama 0.40.22, `http://localhost:11434/v1/chat/completions`, streaming |
| Model | `qwen2.5:7b-instruct`, Q4_K_M, 7.6 B parameters, digest `845dbda0ea48…1a0b697e` (full value in `run.json`) |
| Cost | free: everything ran on this PC |

## Results

| Field | All (n = 20) | English emails | Japanese emails |
| --- | ---: | ---: | ---: |
| Expected items found (recall) | 41 / 51 (80%) | 20 / 27 (74%) | 21 / 24 (88%) |
| Expected items missed | 10 | 7 | 3 |
| Unit right (of found) | 28 / 41 (68%) | 13 / 20 (65%) | 15 / 21 (71%) |
| Quantity right (of found, quantity stated or bounded) | 31 / 41 (76%) | 15 / 20 (75%) | 16 / 21 (76%) |
| Unit price in range (of found) | 38 / 41 (93%) | 20 / 20 (100%) | 18 / 21 (86%) |
| Drafted rows | 84 | 46 | 38 |
| Unrequested rows (extra, not optional) | 10 / 84 (12%) | 6 / 46 (13%) | 4 / 38 (11%) |
| Rows the email excluded (must not appear) | 1 (in 1 email) | 0 | 1 (in 1 email) |
| Failed drafts (error, no rows) | 0 | 0 | 0 |

Every reply was valid JSON that passed the schema. Time per email: 24.2 s to 129.0 s (median 58.9 s, total 20.2 minutes).

Per email (found / expected; rows drafted; unrequested; excluded):

| Email | Lang / currency | Kind | Found | Rows | Unrequested | Excluded |
| --- | --- | --- | :---: | ---: | ---: | ---: |
| e01 | EN / CAD | short | 1 / 1 | 4 | 0 | 0 |
| e02 | EN / CAD | multi-item, quantities | 4 / 4 | 4 | 0 | 0 |
| e03 | EN / CAD | messy | 2 / 2 | 5 | 0 | 0 |
| e04 | EN / CAD | ambiguous | 3 / 3 | 9 | 0 | 0 |
| e05 | EN / CAD | maintenance | 1 / 2 | 1 | 0 | 0 |
| e06 | EN / CAD | multi-item, large | 5 / 6 | 10 | 1 | 0 |
| e07 | EN / CAD | very short | 0 / 2 | 4 | 2 | 0 |
| e08 | EN / CAD | multi-item, exclusion | 3 / 3 | 3 | 0 | 0 |
| e09 | EN / JPY | multi-item | 0 / 3 | 5 | 3 | 0 |
| e10 | EN / JPY | messy, hours | 1 / 1 | 1 | 0 | 0 |
| j01 | JA / JPY | short | 1 / 1 | 5 | 2 | 0 |
| j02 | JA / JPY | multi-item, quantities | 2 / 4 | 4 | 2 | 0 |
| j03 | JA / JPY | maintenance takeover | 2 / 2 | 4 | 0 | 0 |
| j04 | JA / JPY | ambiguous | 1 / 1 | 1 | 0 | 0 |
| j05 | JA / JPY | messy, multi-item | 3 / 3 | 3 | 0 | 0 |
| j06 | JA / CAD | exclusions | 2 / 2 | 6 | 0 | 0 |
| j07 | JA / JPY | system, quantities | 2 / 3 | 5 | 0 | 0 |
| j08 | JA / JPY | design only | 2 / 2 | 2 | 0 | 0 |
| j09 | JA / CAD | infra + maintenance | 3 / 3 | 3 | 0 | 0 |
| j10 | JA / JPY | multi-item, exclusion | 3 / 3 | 5 | 0 | 1 |

## Reading the drafts by hand (same raw outputs)

The scorer is mechanical; reading the drafts shows where it is too kind or too strict.

- **Wrong output language (a real defect).** 11 rows in 4 of the 10 English drafts are partly or wholly Japanese. In e09 (English email, JPY) every row came back in Japanese ("フロントエンド開発（人日）") although the request asked for English; the scorer, using English keywords, found none of its 3 items. Rows in e01, e05 and e10 end in "(人日)" instead of "(person-days)". The JPY currency or the Japanese example in the prompt appears to pull this small model into Japanese.
- **Collapsed or generic rows.** e05 put the whole year into one row, "Monthly WordPress site maintenance (人日)", 12 × CA$800, and dropped the 3 hours a month of content changes. e07 answered a one-page landing page with generic frontend / backend / testing / PM rows and no row naming the page or the signup form. j03 priced 12 months of maintenance at ¥0 a month and the monthly work as three rows of 1 person-day each, so the year costs ¥150,000; a person must rewrite all of it (the scorer counts both items as found, with unit and quantity wrong).
- **Exclusions mostly respected.** No logo or photos (e01), no translation (e08, j06), no coding for the logo-only request (j08), no rebuild (e03, e05). The one excluded row is j10's "物件データ入力の支援" (help entering the property data the client said they would enter). j06's "英語と日本語の翻訳" at CA$0 is a translation row the client excluded; the scorer took it as the bilingual item instead, so this is a second exclusion it missed.
- **Too strict in places.** e09's "フォーム開発" is the inquiry form, and j02's "トップページデザイン（ページ）" / "トップページコーディング" are the LP design and coding under another name; read by hand, recall would be 3 to 5 items higher. e04 paired "UI / UX design" with "Database Design" while "User Interface Design" was also drafted (same counts, wrong pairing).
- **Client names.** Not part of the labels, but checked: all 10 English drafts named the client; 5 of the 9 Japanese emails that state a client name ("架空商事", "架空クリニック", "架空食堂", "架空日本語学校", "架空不動産") came back with an empty client name.
- **Prices** look sane mostly because every English row is CA$800 a day and most Japanese rows ¥50,000–70,000: the model barely varies rates, and two maintenance rows were priced at 0.

## Verdict

Weak for unattended use, usable as a rough first pass that a person corrects. About 4 in 5 requested items show up, but a third of the found rows have the wrong or no unit, a quarter have the wrong quantity, 4 English drafts slipped into Japanese, and 5 Japanese drafts lost a stated client name. Every draft would need editing before it goes to a client, which is the workflow the app enforces (nothing is saved until a person presses Save).

## Changes made after this evaluation (not re-measured)

The run above found three problems. The code now handles them as follows. **The 20 emails have not been re-run since**, so the numbers above describe the app before these changes; no after-fix numbers are claimed.

- **Draft language.** Claude and the local model now draft in the language of the email itself (`detectTextLang` in [`src/lib/ai-estimate.ts`](../src/lib/ai-estimate.ts)); the UI language is used only when the text is too short to tell. After a draft, the rows are checked: in an English draft no row may contain Japanese, in a Japanese draft at least half the rows must. If the check fails, the model is asked once more with a stricter instruction; if the rows are still wrong, the draft is kept and the panel shows "Some rows may not be in the language of the email. Check them before saving." On the Claude path the retry is a second paid call, made only when the first answer fails the check.
- **Client name.** The prompt now says the client is whoever sent the request and points at the greeting, self-introduction, signature and sign-off. When a model still leaves the name empty, [`src/lib/client-name.ts`](../src/lib/client-name.ts) fills it from the email's own text: a "Company:" / "会社名：" line, a company with a legal form (株式会社…, 有限会社…, Inc., Ltd., K.K.), "〇〇様より", a self-introduction near the top ("〇〇の総務担当です", "〇〇です"), "… here." in English, or a signature on its own line at the end. It never guesses; with none of these it stays empty.
- **Unit labels.** A trailing unit bracket is rewritten to the labels the app already uses, in the draft language ([`src/lib/units.ts`](../src/lib/units.ts)): hours / 時間, person-days / 人日, months / 月, pages / ページ, and items as "(lump sum)" / "（一式）" for one or "(items)" / "（個）" for several. "Bug fixes (人日)" in an English draft becomes "Bug fixes (person-days)" without a retry. Brackets that are not exactly a unit word ("（3案）", "(5 pages)") are left alone.
- Demo mode is unchanged (rule-based, follows the UI language).

These rules were written after reading the 20 drafts above, so the same 20 emails would no longer be a fair test of them. Their unit tests use different fictional text (`client-name.test.ts`, `units.test.ts`, `draft-language.test.ts`). The scripts can score a later run next to this one (`EVAL_RUN=<name>` for `run.mts` and `report.mts`), and the scorer now also counts rows not in the email's language (11 rows in 4 English drafts in the run above).

## Limits

- **n = 20, one run, one 7B model.** Differences of a few items between languages are within noise; per-language numbers are 10 emails each.
- The same person wrote the emails, the labels and the scorer; keyword matching under- and over-counts in both directions (see the hand reading).
- Temperature 0 with no seed (as in the app); repeated runs on the same weights usually give the same text, but this was not re-checked.
- **The live Claude path is not tested here** (it is paid). Its request shape, schema handling, refusals and errors are covered by unit tests with a fake client, not its output quality.
