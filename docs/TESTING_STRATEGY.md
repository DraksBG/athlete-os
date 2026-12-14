# Testing Strategy

> Authoritative spec: `APP_PLAN.md §24`.

## Pyramid

| Layer | Share | Tools |
| --- | --- | --- |
| Unit | 50% | Vitest + Testing Library (web), pytest (worker) |
| Integration | 25% | Vitest with real Postgres (Docker), pytest with mocked Garmin |
| Contract / schema | 15% | Zod + Pydantic round-trip tests |
| E2E | 10% | Playwright |

## Web (`apps/web`)

Required test suites (per `APP_PLAN.md §24.2`):
- `test:server` — server actions, route handlers, normalization.
- `test:db` — Drizzle migrations + repository functions.
- `test:analytics` — pure functions over golden fixtures.
- `test:recommendation` — deterministic engine; cover every blocker in §18.3.
- `test:ai` — schema validation; mocked providers via MSW.
- `test:ingest` — bearer auth, idempotency, duplicate handling, payload rejection.
- E2E: smoke flow on `/today` with seeded DB.

Coverage target: **75%** global, **90%** for analytics + recommendation + ingest validation, **85%** for adapters.

## Python worker (`apps/garmin-sync`)

Required tests (per `APP_PLAN.md §24.3`):
- config loading (env vars, defaults, token paths).
- snapshot writing (round-trip JSON + manifest hash).
- idempotency key generation.
- payload validation (Pydantic).
- upload happy-path + retry on 5xx + abort on 4xx.
- 429 handling (no retry-loop).
- auth failure handling (no infinite retries).
- "no secret logging" assertion (capture log output, fail if a known secret value appears).

No real Garmin login in CI.

## CI gate

A PR cannot merge if:
- typecheck fails
- any test suite fails
- build fails
- lint fails
- AI schema tests fail

This file expands as each phase lands its tests.
