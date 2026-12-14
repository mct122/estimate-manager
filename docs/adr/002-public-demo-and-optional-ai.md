# ADR 002: Public demo on Vercel and optional AI drafting

[日本語](002-public-demo-and-optional-ai.ja.md) | English

Status: accepted / 2026-12-14 UTC. Supersedes in part [ADR 001](001-local-scope.md): the "local only" deployment and "no external API" points. ADR 001's single-user, no-authentication scope still holds.

Context: the portfolio needs a link reviewers can open, and the AI draft feature can call a model. ADR 001 assumed a local, single-user app with a local database file.

Decision:
- Deploy a public demo on Vercel. On Vercel the SQLite file lives in the OS temp folder (`os.tmpdir()/estimate-manager`, see `src/lib/db.ts`), is seeded with fictional samples and resets when the instance is recycled. Local runs keep `src/data/estimates.db` (or `DATA_DIR`).
- AI drafting is optional and never saves anything. Three modes, chosen in `src/lib/ai-estimate.ts`: rule-based demo (default, and forced with `AI_DEMO_MODE=1` on the public demo), Claude API when `ANTHROPIC_API_KEY` is set, and an OpenAI-compatible local model with `AI_PROVIDER=ollama`.
- No authentication is added. The demo is a shared sandbox with fictional data only.

Consequences: anyone can try the app for free and no paid API is called on the public demo. Data on the demo is not durable or private, so it must not hold real customer data. Live Claude is rate limited per instance and should only be enabled on a deployment the owner trusts. A production service would still need its own requirements (authentication, persistent storage).
