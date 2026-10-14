# テスト記録と再現手順

実行日: **2026-10-14 UTC**（Windowsホストの日付は10月15日）。コミット前の専用作業ツリーを検証し、改行をLFに正規化したソースのSHA-256を [source-manifest.json](source-manifest.json) に固定しています。

## 環境と結果

Windows / Node.js 24.12.0 / npm 11.6.2 / Next.js 15.5.12 / React 19.2.4 / TypeScript 5.9.3 / Chrome 155.0.8059.40 / Playwright 1.62.1。

| 実行 | 結果 |
|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | クリーン環境へ306パッケージ、終了コード0 |
| `npm run typecheck` | 終了コード0 |
| `npm test` | API 81件・9スイート成功、失敗・skipなし |
| `npm run build` | 本番ビルド成功、終了コード0 |
| Chrome画面操作 | 15項目成功、未捕捉例外なし |
| 印刷 | A4長文明細1ページ、60明細3ページを画像化して全ページを確認 |

実行結果の要約は [API記録](evidence/api-summary.txt) と [画面結果JSON](evidence/browser-results.json)。GitHub Actionsの実行結果はありません。

## ベースラインからの変更

旧版は型チェック・ビルド・既存API70件が成功しましたが、画面操作で以下を再現しました。

1. 「下書き」絞り込み中に送付済みへ変更した行が残る。
2. 備考にオブジェクトを送ると201になり、文字列化されて保存される。
3. 長い連続文字の明細が印刷領域を超える（幅1000pxに対しテーブル約3257px）。
4. 375px画面では明細入力が極端に狭い。

API回帰11件を追加。備考の型、非有限税率、検索特殊文字、不正JSON、故障注入時の作成／更新／複製ロールバック、状態保持・CASCADEを確認しています。

## APIテストの安全性と実行

```powershell
cd src
npm run typecheck
npm test
npm run build
```

`scripts/test.cjs` はapp/lib/types/components/testsを新しい一時ディレクトリへコピーし、既存のdataをコピーしません。子プロセスのcwdもその一時領域です。テストは `ISOLATED_TEST_RUN` ガードで直接起動を防ぎます。テスト用DBではDELETEや故障注入TRIGGERを使うため、テストファイルを直接起動しないでください。

制限付きWindowsサンドボックスではジャンクション作成がEPERMで止まることを確認しました。同じnpm testは通常のホスト実行環境で成功しています。失敗した場合、元DBに向けて直接テストする回避方法は使わず、書き込み可能な隔離コピーとジャンクションを使える環境で再実行してください。

## ブラウザー確認の再現

[実行したチェックのソース](evidence/browser-check.cjs) を同梱しています。既存データを含まない新しい隔離コピーで `npm ci` とビルドを行い、そのコピーだけを127.0.0.1の専用ポートで起動してください。空DBから1回実行する前提です。元のアプリや実データには向けないでください。

Playwright 1.62.1 とChromeを別のQA環境に用意し、`PLAYWRIGHT_MODULE` にPlaywrightモジュールの絶対パス、`BROWSER_EXECUTABLE` にChrome実行ファイル、`INVOICE_TEST_BASE_URL` に専用アプリURLを指定します。設定確認後に `INVOICE_BROWSER_TESTS=synthetic-only` を指定して、リポジトリルートから `node docs/evidence/browser-check.cjs` を実行します。結果は既定で無視対象の `docs/evidence/generated/` に保存されます。ブラウザーツールはアプリ本体の依存関係には追加していません。

確認項目: 作成と丸め、編集と状態保持、絞り込み後の状態変更、複製の二重操作防止とdraft化、保存失敗時の入力保持、小数数量と安全範囲超過の送信抑止、一覧失敗と再試行、検索競合、更新中の検索変更、320px/375px入力、preview URLと長文印刷、60行印刷、削除、存在しない見積書、未捕捉例外。

## 未検証・制約

物理プリンター、OSの印刷ダイアログ操作、Safari/Firefox実機、負荷・p95性能、複数ユーザー、クラウド永続化、バックアップ自動化は検証していません。印刷はChromeヘッドレスPDFとPoppler画像化で確認しました。SQLite実験機能の警告が出るNode.js環境です。認証は元要件どおり対象外です。
