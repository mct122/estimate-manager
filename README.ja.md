# 見積書マネージャー

日本語 | [English](README.md)

[![CI](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/estimate-manager/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

案件の明細・税額・進捗をまとめて管理し、A4の見積書として印刷できる、個人事業主や小規模チームの作業を想定した個人制作アプリです。

## 現在の状態

ローカル・単一ユーザー向けのポートフォリオ作品です。公開デモはありません。画面例はすべて架空データで、既存のSQLiteデータは同梱していません。認証・ユーザー別データ分離・メール送信・決済は対象外です。DB操作はSQLiteで実装しており、モックではありません。

## 画面と主な流れ

新規作成 → 明細追加と金額確認 → 保存 → 検索・編集 → ステータス変更／下書きへの複製 → プレビューと印刷。

![架空データの見積書一覧](docs/screenshots/desktop-list.png)
![金額とステータスを確認するプレビュー](docs/screenshots/desktop-preview.png)
<details><summary>モバイルの明細入力</summary>

<img src="docs/screenshots/mobile-form.png" width="320" alt="明細入力欄を縦配置にしたモバイル画面" />

</details>

## 解決する課題と制作範囲

表計算で別々に管理しがちな案件・顧客・明細・受注状況をひとつの流れにまとめます。既存の個人制作コードを基に、入力検証、データ整合性、失敗時の表示、モバイル入力、印刷を修復しました。特に、絞り込みと更新の不整合、備考の型検証不足、長い明細の印刷はみ出しを再現・修正しています。調査と変更の根拠は[修復計画](docs/repair-plan.md)と[テスト記録](docs/testing.md)にまとめています。

## 自分の役割

個人制作のため、企画から検証まで一人で担当しました。

- **企画・要件**：対象ユーザーと解決する課題を決め、6つの要件と受け入れ条件、対象外（認証・複数ユーザー・決済）を[要件](docs/requirements.md)に定義
- **設計判断**：SQLite・単一のNext.jsプロジェクト・印刷CSSという小さな構成を選び、理由を[判断記録](docs/adr/001-local-scope.md)に残す
- **実装と修復**：絞り込みと更新の不整合、備考の型検証不足、長い明細の印刷はみ出し、保存ボタン連打による二重保存を再現して修正
- **検証**：APIテスト81件、Chromeでの画面検証16項目、再起動後のデータ確認を実施し、[完成基準](docs/final-review.md)にまとめる
- **AIの使い方**：コード・文書・検証の作業にAIアシスタントを使い、要件と受け入れ条件の決定、完了の判断は自分で行う

## 技術構成

TypeScript / Next.js App Router / React / SQLite (`node:sqlite`) / CSS。

- 画面とAPIを同じNext.jsプロジェクトに置き、ローカルで起動するプロセスをまとめる。
- SQLiteの外部キーとトランザクションで、見積書と明細の途中保存を防ぐ。
- 印刷CSSで画面と帳票を共有し、別のPDF生成サービスを必要としない。

採用理由と制約は[構成](docs/architecture.md)・[設計](docs/design.md)・[判断記録](docs/adr/001-local-scope.md)を参照してください。

## 起動と検証

Node.js 24系とnpmを使用します。確認環境はNode.js 24.12.0 / npm 11.6.2。環境変数は不要です。

```powershell
cd src
npm ci
npm run dev -- --port 3107
```

`http://127.0.0.1:3107` を開きます。初回のAPIアクセス時に `src/data/invoices.db` が作られます。画面の「新規作成」から架空の案件を入力して試せます。インターネットや共有ネットワークには公開しないでください。

```powershell
# src 内で実行。サーバーの停止後にビルドしてください。
npm run typecheck
npm test
npm run build
npm run test:browser
npm run start -- --port 3107
```

`npm test` はソースだけを一時領域へコピーし、空の専用DBで実行します。既存の `data/` はコピーしません。テストファイルを直接実行しないでください。Windowsの制限環境でジャンクション作成が拒否された場合は[検証手順](docs/testing.md)を参照してください。

## 確認した品質

最新の全体実行は2026-12-13 UTC（Next.jsを15.5.29へ更新した後）で、クリーンインストール・型チェック・本番ビルド・API **81件**、Chromeの画面 **16項目**、別アプリプロセスへの再起動 **1項目**が成功し、`npm audit` は0件でした。2026-10-15 UTCの最終レビューでは、A4の長文明細1ページと60行・3ページの印刷も画像化し、全ページを確認しています。GitHub Actions でも、`main` へのプッシュとプルリクエストごとに型チェック・APIテスト・本番ビルドを実行しています。画面検証はローカルで実施しています。[完成基準と最終レビュー](docs/final-review.md)、[テスト記録](docs/testing.md)を参照してください。

## 制約と出典

本番の複数ユーザーシステムではありません。認証、CSRF対策、監査ログ、クラウド運用、実機Safari、物理プリンター、負荷試験は未対応または未検証です。資料（docs/）は日本語のみです。コード・文書・検証にはAIアシスタントを使用しています。自動生成された過去の完了報告を現在の動作証拠として扱っていません。

第三者のスクリーンショットや文章は転載していません。参照資料は[出典](docs/sources.md)、機能範囲は[要件](docs/requirements.md)、バックアップと復旧は[運用手順](docs/operations.md)を参照してください。ライセンスは [MIT](LICENSE) です。
