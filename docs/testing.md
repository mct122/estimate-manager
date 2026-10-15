# テスト記録と再現手順

最終実行日：**2026-10-15 UTC**。Windows / Node.js 24.12.0 / npm 11.6.2 / Next.js 15.5.28 / React 19.3.1 / Chrome 155.0.8059.40 / Playwright 1.62.1。LF正規化したソースSHA-256は [source-manifest.json](source-manifest.json) に記録しています。この資料を含む修復コミットが検証対象です。

| 検証 | 結果 |
| --- | --- |
| npm ci | クリーンインストール成功 |
| npm run typecheck | 成功 |
| npm test | API 81件・9スイート成功。失敗/skipなし |
| npm run build | 本番ビルド成功 |
| npm run test:browser | Chrome **16/16**、別プロセス再起動 **1/1**成功 |
| 印刷 | A4長文明細1ページ、60行3ページ。Popplerで全ページを画像化・目視確認 |
| npm audit | 確認時点で0件 |

[ブラウザ記録](evidence/browser-results.json)、[再起動記録](evidence/restart-result.json)、[実行ソース](evidence/browser-check.cjs)。GitHub Actionsの実行結果はありません。既存OAuthにworkflow権限がないためワークフローを追加せず、権限変更や別経路での回避はしません。

## 再実行

```powershell
cd src
npm ci
npm run typecheck
npm test
npm run build
npm run test:browser
```

Node 24系とChromeが必要です。Playwrightは開発依存に固定しています。`npm test` はソースだけを一時領域へコピーし、毎回空のDBを使います。`npm run test:browser` は本番ビルド・空DB・空きloopbackポートを準備し、ブラウザ検証とサーバーの終了/再起動を行い、終了時にサーバーを停止します。元DB・.env・個人レコードはコピーしません。出力される一時領域に合成画面・印刷PDF・結果を診断用に保持します。

Windowsでジャンクション作成がEPERMの場合、通常のホスト環境で実行してください。既存DBを向けた直接テストやISOLATED_TEST_RUNの手動設定で回避しないでください。

画面項目は作成と丸め、編集と状態保持、絞り込み後の状態変更、複製と保存の二重操作防止、保存失敗時の入力保持、不正数値、一覧失敗と再試行、検索競合、更新中の検索変更、320/375px入力、preview URLと長文印刷、60行印刷、削除、不存在、未捕捉例外。再起動は別プロセスで保存済み一覧の全値一致を確認します。

## ベースラインからの変更

旧版は型チェック・ビルド・既存API70件が成功しましたが、画面操作で以下を再現しました。

1. 「下書き」絞り込み中に送付済みへ変更した行が残る。
2. 備考にオブジェクトを送ると201になり、文字列化されて保存される。
3. 長い連続文字の明細が印刷領域を超える（幅1000pxに対しテーブル約3257px）。
4. 375px画面では明細入力が極端に狭い。

API回帰11件を追加。備考の型、非有限税率、検索特殊文字、不正JSON、故障注入時の作成／更新／複製ロールバック、状態保持・CASCADEを確認しています。

## 最終レビュー差分

同期refで保存をロックし、応答後も画面遷移まで再送させません。保存ボタンを同じイベント内で2回操作する回帰シナリオで、新規作成が1件に限られることを確認しました。Next.js 15系列の修正版・Reactを固定し、未使用のESLint設定依存を除きました。型・ビルド検証と明示的なlint実行は別であり、専用lintの成功は主張しません。

## 未検証・制約

物理プリンター、OS印刷ダイアログ、Safari/Firefox実機、負荷・p95性能、複数ユーザー、クラウド、バックアップ自動化は未検証です。印刷はChrome PDFとPoppler画像です。node:sqliteのExperimentalWarningが出るNode環境です。認証・ユーザー別権限は元要件どおり対象外。監査0件は確認時点の既知依存情報であり、安全性全般の保証ではありません。
