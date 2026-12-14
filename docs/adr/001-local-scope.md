# ADR 001: Keep the scope local and single-user

[日本語](001-local-scope.ja.md) | English

> Note (2026-12-14): partly superseded by [ADR 002](002-public-demo-and-optional-ai.md) (public demo on Vercel, optional AI drafting). The text below is unchanged.

Status: applied to this repair / 2026-10-14 UTC

The existing non-functional requirements leave authentication and authorization out of scope. The goal of this work is to repair the existing features so they can be reproduced, and to make the project explainable and verifiable as a personal portfolio. The database setup and Next.js stay as they are; no authentication and no rewrite into a backend in another language are added.

Consequences: startup steps and data integrity can be shown with a small setup. On the other hand, the app cannot be published as a production service for unknown users. Turning it into a public service needs its own requirements.
