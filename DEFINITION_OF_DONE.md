# Definition of Done

A change is done, and may be merged into `main`, only when all of the following are true. Commands run in `src/`.

## Before merge (checked on the pull request)

1. **Type check passes**: `npm run typecheck`.
2. **Unit and integration tests pass with the coverage gate**: `npm run test:coverage`. Every test passes and line coverage stays at or above **90%** (the run fails below that).
3. **Production build passes**: `npm run build`.
4. **System tests pass in Chrome and in Edge**: `npm run test:browser` and `BROWSER_CHANNEL=msedge npm run test:browser` (UI flows, English/Japanese, quality and restart checks).
5. **Accessibility**: the axe-core checks inside the system tests report **0 violations** (WCAG 2.1 A/AA) on every screen in both languages.
6. **CI is green**: GitHub Actions runs items 1–4 (`verify` job, and the `system` job in Chrome and Edge) on every pull request. A pull request with a failing or pending check is not merged.
7. **Both languages are complete**: every new or changed UI string exists in English and Japanese in `src/lib/i18n.ts` (the dictionary-parity test enforces this), and no Japanese is hard-coded in screens or written in code comments.
8. **Docs follow behaviour**: when behaviour, test counts or measured numbers change, `docs/test-report.md` and both READMEs (`README.md`, `README.ja.md`) are updated with real numbers from the runs, never estimates.
9. **No personal information**: no real names, email addresses, client data, real quotes or local paths/usernames in code, tests, fixtures, screenshots, evidence files or commit messages. Demo and test data are fictional only.
10. **Free to run**: no paid API is called by tests, CI or the public demo (`AI_DEMO_MODE=1` on the demo; tests use fakes).

## After merge

11. **Production check**: once the demo has redeployed from `main`, run the read-only smoke check against it, `node ../docs/evidence/smoke-check.cjs`, and record the result in `docs/test-report.md` if it changes. A failure there is fixed with a regression test, like any other defect.
