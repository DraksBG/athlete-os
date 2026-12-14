# AthleteOS — Garmin Sync Worker

Private Python worker that fetches Garmin Connect data and pushes it to the AthleteOS ingest API.
Spec: [`../../docs/GARMIN_SYNC_SPEC.md`](../../docs/GARMIN_SYNC_SPEC.md) · [`../../docs/APP_PLAN.md §12, §28`](../../docs/APP_PLAN.md).

> **Personal use only.** This worker is the *only* component allowed to touch Garmin login. The web app must never see your credentials.

## Setup

```bash
cd apps/garmin-sync

# install uv if you don't have it
curl -LsSf https://astral.sh/uv/install.sh | sh

# create venv + install
uv sync --extra dev

# fill in env
cp ../../.env.example .env
$EDITOR .env

# verify the install
uv run athleteos-garmin doctor
```

## CLI

| Command | Status |
| --- | --- |
| `doctor` | implemented (Phase 0) |
| `auth login` | Phase 1 |
| `auth status` | Phase 1 |
| `sync today` | Phase 1 |
| `sync date YYYY-MM-DD` | Phase 1 |
| `sync range FROM TO` | Phase 1 |
| `sync backfill --days N` | Phase 1 |
| `upload pending` | Phase 1 |

## Tests

```bash
uv run pytest
```

No real Garmin login in CI — see `docs/TESTING_STRATEGY.md`.
