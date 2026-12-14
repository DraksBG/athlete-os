# AthleteOS

A personal training-intelligence app. It pulls daily health and activity data from Garmin Connect,
normalises it into its own schema, computes recovery and load analytics, and answers one question
each morning: train hard, train easy, maintain, deload, or rest?

The recommendation is deterministic. An LLM explains it in plain language but cannot override the
rules that block hard training (poor recovery, illness, injury flags).

It is built for a single owner and a private deployment, not as a public service.

## How it works

```
Garmin Connect
  → Python sync worker        fetches raw JSON, validates it, uploads it
  → Ingest API                authenticated, idempotent, stores raw snapshots
  → Normalisation             raw payloads → canonical tables
  → Analytics engine          HRV and resting-HR baselines, sleep debt, training load
  → Recommendation engine     readiness score, hard blockers, session template
  → AI explanation            schema-validated; falls back to the deterministic result
  → Dashboard
```

The UI reads canonical tables only. Nothing outside the normalisers knows the shape of a Garmin
response, so the sync source can be replaced without touching analytics or screens.

## Repository layout

```
apps/
  web/            Next.js 15 (App Router), React 19, TypeScript, Drizzle ORM, Better Auth
  garmin-sync/    Python 3.12 worker: python-garminconnect, Pydantic, Typer, httpx
packages/
  schemas/        Zod schemas shared by the web app (Garmin payloads, canonical types, recommendations)
docs/             Product plan, analytics and sync specifications, design system
infra/            Local Postgres (Docker Compose), CI notes
```

Inside `apps/web/src/server`: `ingest`, `normalization`, `analytics`, `recommendation`, `ai`,
`dashboard`, `profile`, `auth` and `db`.

## Stack

| Area | Choice |
| --- | --- |
| Web | Next.js 15, React 19, TypeScript (strict), Tailwind CSS, shadcn/ui |
| Data | Postgres, Drizzle ORM and migrations |
| Auth | Better Auth, single-owner allowlist, magic-link sign-in |
| Validation | Zod (web), Pydantic (worker) |
| AI | Vercel AI SDK behind a provider router |
| Worker | Python 3.12, uv, python-garminconnect |
| Tests | Vitest, Testing Library, Playwright, pytest |
| CI | GitHub Actions: typecheck, lint, test, build; ruff, mypy, pytest |

## Run it locally

Requires Node 20.11+, pnpm 9, Docker, and uv for the worker.

```bash
pnpm install
pnpm db:up                                  # local Postgres
cp .env.example apps/web/.env.local         # then fill in the values
pnpm --filter web db:migrate
pnpm dev                                    # http://localhost:3000
```

The worker has its own notes in [`apps/garmin-sync/README.md`](apps/garmin-sync/README.md).

## Tests

```bash
pnpm test                                   # web and shared schemas (Vitest)
pnpm py:test                                # worker (pytest)
pnpm typecheck && pnpm lint
```

Database tests need the local Postgres and skip themselves when it is not reachable.

## Data and privacy

- The Garmin fixtures under `apps/web/tests/fixtures/garmin/` are synthetic. See the README in
  that folder.
- Garmin credentials stay in the worker. The web app only ever receives authenticated ingest
  payloads.
- Only derived metrics and summaries are sent to an AI provider, never raw Garmin JSON or GPS
  routes.

## Status

Ingest, normalisation, athlete profile and onboarding, the dashboard, the analytics engine, the
recommendation engine and the AI explanation layer are implemented and tested. The plan builder and
longer-term insights described in [`docs/APP_PLAN.md`](docs/APP_PLAN.md) are not built yet.

## Licence

MIT. See [`LICENSE`](LICENSE).
