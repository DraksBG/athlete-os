# Garmin Sync Spec

> This file expands `APP_PLAN.md §12, §28`. If they conflict, **`APP_PLAN.md` wins** until reconciled in a single PR.

## Scope

The Python sync worker at `apps/garmin-sync/` is the only component allowed to touch Garmin Connect. It fetches data, writes raw snapshots locally, and POSTs validated payloads to the AthleteOS ingest API.

## Hosts

- **MVP:** local Mac via `launchd` (per `APP_PLAN.md §12.11`).
- **Later:** VPS / mini PC with cron + systemd. Migration tracked in a Phase 11+ retro.

## CLI surface (target)

```bash
athleteos-garmin doctor               # env + tokens + ingest connectivity check
athleteos-garmin auth login           # interactive login, stores tokens
athleteos-garmin auth status          # token freshness
athleteos-garmin sync today
athleteos-garmin sync date 2026-05-09
athleteos-garmin sync range 2026-02-09 2026-05-09
athleteos-garmin sync backfill --days 90
athleteos-garmin export snapshot --date 2026-05-09
athleteos-garmin upload pending
```

Phase 0 implements only `doctor`. The rest land in Phase 1.

## Required env vars

```env
GARMIN_EMAIL=
GARMIN_PASSWORD=
GARMINTOKENS=~/.athleteos/garmin/tokens   # also accept ~/.garminconnect

ATHLETEOS_INGEST_URL=https://your-app.example.com/api/ingest/garmin-personal
ATHLETEOS_INGEST_KEY=

ATHLETEOS_RAW_DIR=~/.athleteos/garmin/raw
ATHLETEOS_LOG_LEVEL=info
ATHLETEOS_SYNC_MODE=personal
```

`doctor` must succeed even if `GARMIN_EMAIL` / `GARMIN_PASSWORD` are unset (it reports them as missing rather than failing).

## Method-name discipline

`python-garminconnect` exposes 130+ methods. **Do not guess names.** Run the bundled demo, pick what we need, and record it in `docs/GARMIN_METHOD_MAP.md` (`APP_PLAN.md §14.3`).

## Testing

- pytest + Pydantic + fixture JSON.
- No real Garmin login in CI.
- Required tests listed in `APP_PLAN.md §24.3`.

## Not-now

- Public OAuth / multi-user.
- Garmin Developer Program API (deferred to `APP_PLAN.md §34.1`).
- Strava as a data source (forbidden — `APP_PLAN.md §4.2`).
