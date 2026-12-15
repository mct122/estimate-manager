# 構成

日本語 | [English](architecture.md)

```mermaid
flowchart LR
    UI[React画面: 一覧・EstimateForm・AI下書きパネル・印刷用見積書] --> API[Next.js Route Handlers /api/estimates]
    Legacy[/api/invoices 旧パスの別名/] -. rewrite .-> API
    API --> Validation[入力検証]
    API --> DB[(SQLite estimates.db)]
    UI --> Draft[POST /api/estimates/draft]
    Draft --> Demo[デモ: ルールベース・プロセス内]
    Draft -. ANTHROPIC_API_KEY .-> Claude[Claude API]
    Draft -. AI_PROVIDER=ollama .-> Local[OpenAI互換のローカルモデル]
    UI --> Print[印刷CSS・ブラウザー印刷]
```

## コードの配置

実行ルートは `src/`。画面とAPIを1つのNext.js（App Router）プロジェクトで提供する。

- 画面：`app/page.tsx`（一覧・案件サマリー・ページ送り）、`app/estimates/new/page.tsx` と `app/estimates/[id]/edit/page.tsx`（どちらも `components/EstimateForm.tsx` を使用）、`app/estimates/new/sample/[slug]/page.tsx`（サンプル依頼ごとに事前生成したページ。`/estimates/new?sample=<slug>` は `next.config.ts` でここに書き換えられ、サンプル文はHTMLに含まれる。デモモードでは読み込み時に下書きし、ライブモードではボタンを待つ。`?sample=<slug>&lang=ja` は `.../sample/<slug>/ja` に書き換えられ、ルートレイアウトがサーバー側で日本語のまま描画する。`?lang=en|ja` はどのページでも表示言語を指定できる。`/`・`/estimates/<id または new>`・見積書の `edit` / `preview` に `?lang=ja` が付くと、末尾に `ja` を足した日本語版（`app/ja/page.tsx`・`app/estimates/new/ja/page.tsx`・`app/estimates/[id]/ja/page.tsx`・`.../edit/ja`・`.../preview/ja`、いずれも元のページを再エクスポート）に書き換えられ、ルートレイアウトがサーバー側で日本語のまま描画する（`routeLang`））、`app/estimates/[id]/page.tsx`（印刷用見積書。`app/estimates/[id]/preview/page.tsx` は同じものを再エクスポート）。EN / 日本語の切り替えと辞書は `components/LanguageProvider.tsx` と `lib/i18n.ts`。
- API：`app/api/estimates/route.ts`（絞り込み・並べ替え・ページ送りつきの一覧、作成）、`app/api/estimates/[id]/route.ts`（取得・置換・削除）、`[id]/status/route.ts`、`[id]/duplicate/route.ts`、`summary/route.ts`（通貨別の案件サマリー）、`draft/route.ts`（AI下書き）。
- 共通ロジック：`lib/estimate-validation.ts`（APIと送信前のフォームで共用）、`lib/currency.ts`（カナダドル・円の表記と税の行）、`lib/estimate-terms.ts`（有効期間と支払条件）、`lib/api-errors.ts`（変わらないエラーコード）、`lib/list-query.ts`、`lib/summary.ts`、`lib/security-headers.ts`。

## データ

- `lib/db.ts` は最初のAPI呼び出しで遅延してDBを開き、ビルド時のモジュール読込では開かない。WAL・外部キー・`busy_timeout=5000` を有効化し、初期化完了後に接続をキャッシュする。
- 保存場所：`DATA_DIR` があればそこ。なければローカル実行では `process.cwd()/data/estimates.db`（通常は `src/data/`）、Vercel（`VERCEL` が設定済み）では `os.tmpdir()/estimate-manager/estimates.db`。VercelのDBは一時的なもので、架空のサンプル（`lib/sample-data.ts`。ローカルでも `SEED_SAMPLE_DATA=1` で投入）が入り、インスタンスが入れ替わると消える。デモ用の置き場であり、永続ストレージではない。
- テーブル：`estimates` 1対多 `estimate_items`（削除はCASCADE）。`estimates` には `currency`（JPY/CAD）、`tax_rate`、`pst_rate`、`valid_days`、`payment_terms`、`total_amount`、`won_at` などがあり、`CHECK` 制約つき。作成・更新・複製はBEGIN/COMMIT、失敗時ROLLBACK。
- 起動時の移行（`lib/db.ts`）：古い `invoices.db` と `invoices` / `invoice_items` テーブルを改名し、古いDBに新しい列を追加する（`addCurrencyColumn`、`addPstColumn`、`addWonAtColumn`、`addTermsColumns`）。

## AI下書き（任意）

`POST /api/estimates/draft`（`app/api/estimates/draft/route.ts`）は貼り付けた文章から下書きを作り、フォームに入れる。DBには書かず、人が確認して保存する。同じパスの `GET` はパネルの表示用に現在のモードを返す。モードは `lib/ai-estimate.ts` の `resolveMode` が次の順で決める。

| モード | 選ばれる条件 | 実行場所 |
| --- | --- | --- |
| デモ（ルールベース） | `AI_DEMO_MODE=1`、またはほかの提供元が未設定 | Next.jsのプロセス内（`lib/demo-drafter.ts`）。通信・キー・費用なし。公開デモは `AI_DEMO_MODE=1` |
| ローカルモデル | `AI_PROVIDER=ollama` | OpenAI互換のサーバー。既定はOllama `http://localhost:11434/v1`、`qwen2.5:7b-instruct`（`OLLAMA_BASE_URL`、`OLLAMA_MODEL`、`OLLAMA_TIMEOUT_MS`、既定600秒）。CPUだけの遅いモデルが固定のヘッダー待ち時間で切られないよう `node:http`/`node:https` で呼ぶ |
| Claude | `ANTHROPIC_API_KEY` が設定済み | `@anthropic-ai/sdk` でAnthropic APIを構造化出力つきで呼ぶ（`ANTHROPIC_MODEL` で既定モデルを変更可）。レート制限はこのモードだけ（`lib/rate-limit.ts`、`AI_RATE_LIMIT_PER_MINUTE`、既定は1クライアント毎分10回、インスタンスごとのメモリ内カウント） |

3つとも同じZodスキーマと `sanitizeDraft` で検査した同じ形を、指定の言語・通貨で返す。環境変数の一覧は `src/.env.example`。

## 旧「invoice」パス

アプリは invoices から estimates に改名した。`next.config.ts` が `/api/invoices` と `/api/invoices/:path*` を見積のハンドラーに書き換え（全メソッド）、`Deprecation: true` と `/api/estimates` への `Link` ヘッダーを付ける。旧ページ `/invoices/:path*` は `/estimates/:path*` へ恒久リダイレクトする。

## 印刷用見積書

`app/estimates/[id]/page.tsx` が帳票を描き、`app/globals.css`（`@media print`、`@page { size: A4; margin: 20mm }`）が操作部分を隠す。項目：表題、架空の発行元（`lib/i18n.ts` の `issuer.*`）、見積番号、作成日（`created_at` のUTC日付）、有効期限（作成日＋`valid_days`。APIが `valid_until` として返す）、顧客名、案件名、支払条件（`terms.<code>`）、「御見積金額（税込）」欄、明細、小計、GST（カナダドル）または消費税（円）、任意のBC州PST（カナダドル）、合計、備考。金額は見積書自身の通貨、見出しは画面の言語に従う。

## 範囲

認証・メール・決済はない。単一ユーザー用の道具で、公開デモは共有のリセットされる試用環境である。[ADR 001](adr/001-local-scope.ja.md)・[ADR 002](adr/002-public-demo-and-optional-ai.ja.md)を参照。
