# 構成

```mermaid
flowchart LR
    UI[React画面・共通InvoiceForm] --> API[Next.js Route Handlers]
    API --> Validation[入力検証]
    API --> DB[(SQLite: data/invoices.db)]
    UI --> Print[印刷CSS・ブラウザー印刷]
```

- 実行ルートは `src/`。`app/` は画面とAPI、`components/InvoiceForm.tsx` は作成・編集共通フォーム、`lib/invoice-validation.ts` はサーバーと保存前チェック、`lib/db.ts` は遅延DB初期化。
- DBは `process.cwd()/data/invoices.db`。ビルド時のモジュール読込では開かない。WAL・外部キー・busy_timeout=5000msを有効化し、初期化完了後に接続をキャッシュする。
- invoices 1対多 invoice_items。削除は外部キーCASCADE。作成・更新・複製はBEGIN/COMMIT、失敗時ROLLBACK。
- ローカルファイルのため永続ボリュームなしのサーバーレス環境へそのまま配置する前提ではない。
- 認証・外部API・メール・決済はない。単一ユーザーのローカル用である。
