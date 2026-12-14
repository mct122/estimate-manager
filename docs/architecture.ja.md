# 構成

日本語 | [English](architecture.md)

```mermaid
flowchart LR
    UI[React画面・共通EstimateForm] --> API[Next.js Route Handlers]
    API --> Validation[入力検証]
    API --> DB[(SQLite: data/estimates.db)]
    UI --> Print[印刷CSS・ブラウザー印刷]
```

- 実行ルートは `src/`。`app/` は画面とAPI、`components/EstimateForm.tsx` は作成・編集共通フォーム、`lib/estimate-validation.ts` はサーバーと保存前チェック、`lib/db.ts` は遅延DB初期化。
- DBは `process.cwd()/data/estimates.db`。ビルド時のモジュール読込では開かない。WAL・外部キー・busy_timeout=5000msを有効化し、初期化完了後に接続をキャッシュする。
- estimates 1対多 estimate_items。削除は外部キーCASCADE。作成・更新・複製はBEGIN/COMMIT、失敗時ROLLBACK。
- ローカルファイルのため永続ボリュームなしのサーバーレス環境へそのまま配置する前提ではない。
- 認証・外部API・メール・決済はない。単一ユーザーのローカル用である。
