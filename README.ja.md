# 見積書マネージャー

日本語 | [English](README.md)

[![CI](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml) ![Unit + integration tests](https://img.shields.io/badge/unit%20%2B%20integration%20tests-175%20passing-brightgreen) ![Coverage](https://img.shields.io/badge/line%20coverage-97.8%25-brightgreen) ![System tests](https://img.shields.io/badge/system%20tests-44%2F44%20Chrome%20%2B%20Edge%2C%20in%20CI-brightgreen) ![Accessibility](https://img.shields.io/badge/axe%20WCAG%202.1%20AA-0%20violations-brightgreen) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

案件の明細・税額・進捗をまとめて管理し、A4の見積書として印刷できる、個人事業主や小規模チーム向けのアプリです。顧客のメールを貼るとClaudeが見積の明細を下書きする **AI下書き機能** があります。

**公開デモ: https://estimate-manager-demo.vercel.app**（架空のサンプルデータ入りのデモモード。データはときどきリセットされます）

![顧客のメールを貼ると、単価つきの明細がフォームに入る様子](docs/screenshots/ai-draft.gif)

*顧客のメールを貼ってボタンを押し、下書きされた明細と合計を確認してから保存します。人が「保存」を押すまで何も保存されません。*

## ケーススタディ：営業時代の課題を自分で解決する

**課題**　エンジニアになる前、私は営業チームを率いていました。問い合わせが来るたびに、メールを読んで依頼内容を整理し、案件名・顧客名・作業ごとの数量と単価を見積書に打ち直していました。価値があるのは判断の部分で、打ち直しは価値を生まないうえにミスの元でした。

**作ったもの**　まず、入力検証・安全な金額計算・ステータス管理・A4印刷を備えた見積アプリを作り、その上にAI下書きを足しました。問い合わせを貼ってボタンを押すと、案件名・顧客名・単価つきの明細がフォームに入り、「納期3月末に間に合うか確認」のような顧客への確認事項も表示されます。保存は担当者が内容を確認して「保存」を押すまで行いません。AIが下書きし、人が決めます。

**実測値**（デモモード、本番ビルド、Playwright経由のGoogle Chrome、2026-12-13。スクリプト [`docs/evidence/ai-draft-check.cjs`](docs/evidence/ai-draft-check.cjs)、結果 [`ai-draft-results.json`](docs/evidence/ai-draft-results.json)）

| サンプル | 下書きされた明細 | 自動入力された欄 | 手入力が不要になった文字数 | クリックから入力完了まで |
|---|---|---|---|---|
| 日本語の問い合わせメール（196字） | 6行 | 20欄 | 137字 | 80 ms |
| 業務アプリの要件メモ（116字） | 7行 | 22欄 | 145字 | 78 ms |
| 英語の依頼（173字） | 7行 | 23欄 | 157字 | 64 ms |

3件とも下書きのまま通常のフォームから保存できました。顧客名が書かれていなかった1件だけ、顧客名を手入力しています。これはルールベースのデモモードの数値なので、示しているのは作業の流れ（自動入力された欄と省けた入力）であり、Claudeの回答の質ではありません。ライブのClaudeの経路は偽のクライアントを使ったテスト（リクエストの形、スキーマ、拒否、エラー、レート制限）で確認していますが、出力の質は測っていません。公開デモでは有料APIを呼ばない設計です。

**実ユーザーで次に測ること**：「メール受信から見積送付まで」の所要時間の前後比較と、保存前に担当者が修正した明細の数。

## AI下書き（Claude）

![メールから見積フォームを下書きした画面](docs/screenshots/ai-draft.png)

- **ライブモード**：`ANTHROPIC_API_KEY` を設定すると、公式TypeScript SDKでClaude（既定は `claude-opus-5-5`、`ANTHROPIC_MODEL` で変更可）を呼び出します。**Structured Outputs**（Zodスキーマ）で必ずJSONとして受け取り、拒否時のサーバー側フォールバックも有効です。
- **デモモード**（キー未設定時の既定、または `AI_DEMO_MODE=1`）：通信もシークレットも不要なルールベースの下書きを使い、画面に「デモモード」と表示します。公開デモはこのモードで動かすため、APIクレジットを消費しません。
- **ガードレール**：メール本文は `<request>` タグ内の「データ」としてClaudeに渡し、指示としては扱いません。下書きはClaude・デモどちらの場合も、フォームが受け付ける値（数量は1以上の整数、単価は0以上、文字数上限、最大30行）に補正します。APIエラー・拒否・解析失敗は502/422の分かりやすいメッセージで返します。
- コード：[`src/lib/ai-estimate.ts`](src/lib/ai-estimate.ts)、[`src/lib/demo-drafter.ts`](src/lib/demo-drafter.ts)、[`src/app/api/estimates/draft/route.ts`](src/app/api/estimates/draft/route.ts)。テストは偽のSDKクライアントを使うため、CIにキーは不要です。

## 英語／日本語の切り替え

初期表示は**英語**です。ヘッダーの **EN / 日本語** タブで、一覧・フォーム・入力エラー・AIパネル・印刷用の見積書・金額表記（`¥1,234` / `1,234 円`）がまとめて切り替わります。選んだ言語はブラウザに保存され、入力途中のフォーム内容は切り替えても消えません。AI下書きも選んだ言語で出力します（Claudeには出力言語を指定し、デモモードは全ルールに英語・日本語の文言を用意）。

| English | 日本語 |
| --- | --- |
| ![英語の見積書一覧](docs/screenshots/i18n-list-en.png) | ![日本語の見積書一覧](docs/screenshots/i18n-list-ja.png) |

- コード：[`src/lib/i18n.ts`](src/lib/i18n.ts)（辞書は1か所、キーは型で管理）、[`src/components/LanguageProvider.tsx`](src/components/LanguageProvider.tsx)
- テスト：両言語のキーとプレースホルダーが一致すること、英語に日本語が混ざらないこと、画面やコンポーネントに日本語の直書きがないことを検査します。[ブラウザ確認9項目](docs/evidence/i18n-check.cjs)で、初期言語・切り替え・再読み込み後の保持・入力内容の保持・入力エラーとAI下書きの言語を確認しています。

## 画面と主な流れ

新規作成（またはメールからAI下書き） → 明細の調整と金額確認 → 保存 → 検索・編集 → ステータス変更／下書きへの複製 → プレビューと印刷。

![架空データの見積書一覧](docs/screenshots/desktop-list.png)
![金額とステータスを確認するプレビュー](docs/screenshots/desktop-preview.png)
<details><summary>モバイルの明細入力</summary>

<img src="docs/screenshots/mobile-form.png" width="320" alt="明細入力欄を縦配置にしたモバイル画面" />

</details>

## 自分の役割

個人制作のため、企画から検証まで一人で担当しました。

- **企画・要件**：対象ユーザーと解決する課題を決め、要件と受け入れ条件、対象外（認証・複数ユーザー・決済）を[要件](docs/requirements.md)に定義
- **設計判断**：SQLite・単一のNext.jsプロジェクト・印刷CSSという小さな構成を選び、理由を[判断記録](docs/adr/001-local-scope.md)に残す
- **実装と修復**：絞り込みと更新の不整合、備考の型検証不足、長い明細の印刷はみ出し、保存ボタン連打による二重保存を再現して修正
- **AI機能**：「AIが下書き、人が確認して保存」の流れ、Structured Outputsのスキーマ、入出力のガードレール、キー不要のデモモードを設計
- **検証**：[テスト計画書](docs/test-plan.md)を作り、単体・結合テスト175件（API・ロジック・画面部品）と総合テスト44項目（Chrome・Edge、アクセシビリティ、セキュリティ、性能、再起動）を実施。見つかった不具合6件を修正し[テスト結果報告書](docs/test-report.md)にまとめる

## AIとの作り方

AIのコーディングアシスタント（Claude Code）を「速い後輩」として使っています。コード・テスト・資料の大部分はAIが書き、課題設定・判断・品質の基準は自分が持ちます。

| 自分が決めたこと | AIがやったこと | 品質をどう担保したか |
| --- | --- | --- |
| 課題（営業時代の「メールから見積への打ち直し」）、「AIが下書きし人が保存する」ルール、対象外の範囲 | フォーム・API・SQLiteのスキーマ・AI下書き・デモモードの実装 | すべての変更はCI（型チェック、カバレッジ90%基準つきの175件のテスト、ブラウザでの実行）を通ってからマージ |
| カナダの読み手に向けて英語を既定にし、ページ内で EN / 日本語 を切り替える | 辞書・切り替え・日本語の直書きを検出するテストを作成 | 両言語を画面ごとにブラウザのテストで確認 |
| 合格基準つきのテスト計画書を書き、公開デモにもスモークテストをかける | 計画書・チェック・報告書を作成 | 公開デモのスモークテストで実際の不具合（英語メールのページ数の読み落とし）を見つけ、回帰テストつきで修正 |
| 公開デモと評価で有料APIは使わない、本番への反映は自分のOK後のみ | ルールベースのデモモードとレート制限を実装 | 有料のライブ評価の提案は見送り、推測の数字は書かずに未測定と明記 |

## 技術構成

TypeScript / Next.js App Router / React / SQLite (`node:sqlite`) / Anthropic TypeScript SDK + Zod / CSS。

- 画面とAPIを同じNext.jsプロジェクトに置き、起動するプロセスをまとめる。
- SQLiteの外部キーとトランザクションで、見積書と明細の途中保存を防ぐ。
- 印刷CSSで画面と帳票を共有し、別のPDF生成サービスを必要としない。

採用理由と制約は[構成](docs/architecture.md)・[設計](docs/design.md)・[判断記録](docs/adr/001-local-scope.md)を参照してください。

## 起動と検証

Node.js 24系とnpmを使用します。確認環境はNode.js 24.12.0 / npm 11.6.2。環境変数は不要です（AI下書きはデモモードで動きます）。

```powershell
cd src
npm ci
npm run dev -- --port 3107
```

`http://127.0.0.1:3107` を開きます。初回のAPIアクセス時に `src/data/estimates.db` が作られます。`SEED_SAMPLE_DATA=1` で架空のサンプル見積を入れて起動できます。ライブのClaudeを使う場合は `ANTHROPIC_API_KEY` を `src/.env.local`（コミットしない）に設定してください。

```powershell
# src 内で実行。サーバーの停止後にビルドしてください。
npm run typecheck
npm run test:coverage   # 単体・結合テスト（API・ロジック・画面部品）。行カバレッジが90%未満なら失敗
npm run build
npm run test:browser    # 総合テスト（Chrome）。Edgeは $env:BROWSER_CHANNEL="msedge" を付けて実行
node ../docs/evidence/smoke-check.cjs   # 公開デモへの読み取り専用スモークテスト
```

`npm test` はソースだけを一時領域へコピーし、空の専用DBで実行します。既存の `data/` はコピーしません。Windowsの制限環境でジャンクション作成が拒否された場合は[検証手順](docs/testing.md)を参照してください。

## デモの公開（Vercel）

1. Vercelでリポジトリをインポートし、**Root Directory** を `src` にします。Next.jsとNode.js 24は `package.json` から自動判定されます。
2. 環境変数 `AI_DEMO_MODE=1` を設定し、公開デモが有料APIを呼ばないようにします。
3. デプロイします。Vercel上ではDBを関数の一時領域に置き、架空のサンプル見積を投入します。インスタンスが入れ替わるとリセットされるため、デモ用であり永続保存ではありません。

## 確認した品質

[テスト計画書](docs/test-plan.md)に沿って実施し、結果を[テスト結果報告書](docs/test-report.md)にまとめました（どちらも英語）。最新の全体実行は2026-12-14です。

| レベル | 内容 | 結果 |
| --- | --- | --- |
| 単体・結合 | API、検証、計算、AI下書き、レート制限、言語切り替え、画面部品（jsdom） | **175件**成功、行カバレッジ **97.8%**（分岐90.9%） |
| 総合（画面） | 作成・編集・検索・印刷・言語切り替え・キーボード操作・再起動 | Chrome / Edge 各 **44項目**成功（Chrome はCIでも毎回実行） |
| アクセシビリティ | axeでWCAG 2.1 A/AA、4画面×英語・日本語 | 違反 **0件** |
| セキュリティ | XSS、SQLらしき入力、不正・巨大な入力、セキュリティヘッダー | すべて成功 |
| 性能 | 見積300件で一覧取得p95、描画時間、同時保存50件 | 一覧p95 5ms、描画最大171ms、同時保存50件すべて正確 |

修正した不具合は、表の見出しのコントラスト不足、明細入力欄のフォーカス表示なし、英語画面に日本語のサーバーエラーが出る件、AI下書きのレート制限なし、セキュリティヘッダーなし、公開デモで見つかった英語下書きの読み取り漏れの6件です。GitHub Actions でも、`main` へのプッシュとプルリクエストごとに型チェック・カバレッジしきい値つきのテスト・本番ビルド、Chromeでの総合テストを実行しています（Edgeはローカルで実施）。[完成基準と最終レビュー](docs/final-review.md)、[テスト記録](docs/testing.md)も参照してください。

## 制約と出典

本番の複数ユーザーシステムではありません。認証、CSRF対策、監査ログ、実機Safari、物理プリンター、本格的な負荷試験は未対応または未検証です。AI下書きのレート制限はライブモードのみ・インスタンスごとのメモリ内カウントです。ライブのClaudeは信頼できる環境でのみ有効にしてください。デモモードの単価はサンプル値で、市場データではありません。テスト計画書と結果報告書は英語、それ以外の資料（docs/）は日本語です。

第三者のスクリーンショットや文章は転載しておらず、サンプルの会社はすべて架空です。参照資料は[出典](docs/sources.md)、機能範囲は[要件](docs/requirements.md)、バックアップと復旧は[運用手順](docs/operations.md)を参照してください。ライセンスは [MIT](LICENSE) です。
