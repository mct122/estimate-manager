# Final review and completion criteria (2026-10-15)

English | [日本語](final-review.ja.md)

## What counts as complete

A single user, on their own PC, can create an estimate for a fictional project, check its line items and tax, and search, update, duplicate, change the status of, delete and print it on A4, all reproducibly. No authentication or shared service is added.

| Criterion | Evidence |
| --- | --- |
| CRUD, calculation, atomic saves | 81 API tests; rollback under injected failures |
| Errors and repeated actions | Repeated save/duplicate clicks, network failures, out-of-order search responses, changing the search during an update |
| Screens and the printed document | 16 Chrome checks, 320/375 px widths, every page image checked for long A4 text and a 60-line, 3-page estimate |
| Persistence | After a restart in a separate process, every value in the list matches |
| Reproducibility | `npm ci` succeeds, an automatic isolated runner with an empty database, type check and production build succeed |
| Docs match the code | Current requirements, design, start commands and run records updated |

The review found a missing guard against repeated save clicks, which was fixed. Next.js was pinned to 15.5.28 and loopback was made the default host. The dependency audit, including runtime and development dependencies, reported 0 issues at the time of the check.

The original user data was not brought into the repaired copy; verification used synthetic data only. The repair was reviewed through branches and pull requests in a private repository.

## Update on 2026-12-13

Before publishing, the following were updated:

- Next.js 15.5.28 had one reported moderate vulnerability, so it was updated to 15.5.29.
- GitHub Actions CI was added (`npm ci`, type check, API tests, production build).
- After the update, `npm ci`, the type check, the 81 API tests, the production build, the 16 Chrome checks and the one separate-process restart check were run again and all passed. The dependency audit reported 0 issues.

No deployment was made at that time.

These are completion criteria for local use. Performance targets, multiple users, authentication/CSRF, physical printers, all browsers and cloud operation are explicitly listed as not met. See the [test record](testing.md) (Japanese) and the [current requirements](requirements.md) (Japanese).

These criteria are historical. The current merge criteria are in the [Definition of Done](../DEFINITION_OF_DONE.md), and the latest run is in the [test report](test-report.md).
