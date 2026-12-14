# Architecture

[日本語](architecture.ja.md) | English

```mermaid
flowchart LR
    UI[React screens and shared EstimateForm] --> API[Next.js Route Handlers]
    API --> Validation[Input validation]
    API --> DB[(SQLite: data/estimates.db)]
    UI --> Print[Print CSS and browser printing]
```

- The app root is `src/`. `app/` holds the screens and the API, `components/EstimateForm.tsx` is the form shared by create and edit, `lib/estimate-validation.ts` holds the checks used by the server and before saving, and `lib/db.ts` initializes the database lazily.
- The database is `process.cwd()/data/estimates.db`. It is not opened when modules load during the build. WAL, foreign keys and busy_timeout=5000 ms are enabled, and the connection is cached once initialization has finished.
- estimates has a one-to-many relation to estimate_items. Deletes cascade through the foreign key. Create, update and duplicate run inside BEGIN/COMMIT and ROLLBACK on failure.
- Because the data is a local file, the app is not meant to be deployed as-is to a serverless host without a persistent volume.
- There is no authentication, external API, email or payment. It is a local, single-user tool.
