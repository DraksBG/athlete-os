# Garmin Method Map

> Authoritative product spec: `APP_PLAN.md §14.3`.

This file maps each piece of data we fetch to the exact `python-garminconnect` (Cyberjunky's `python-garminconnect` v0.3.3) method we call. Verified by introspecting `Garmin` from the installed package on 2026-05-09 (Python 3.12.11). Re-verify whenever the dependency is bumped.

`cdate` and `fordate` are date strings in `YYYY-MM-DD`. All `get_*` methods are instance methods on a logged-in `Garmin` client.

| Data needed | `python-garminconnect` method | Raw file (under `~/.athleteos/garmin/raw/<YYYY>/<MM>/<DD>/`) | Canonical table | Notes |
| --- | --- | --- | --- | --- |
| Daily summary | `client.get_user_summary(cdate)` | `daily-summary.json` | `daily_health_summaries` | Aliased as `get_stats(cdate)`. Source for steps, calories, intensity minutes, resting HR. |
| HRV | `client.get_hrv_data(cdate)` | `hrv.json` | `daily_health_summaries` | Returns `None` on devices/days without HRV. Snapshot the `None` as `null` in JSON; the normalizer must treat absence as "no HRV recorded today," not an error. |
| Sleep | `client.get_sleep_data(cdate)` | `sleep.json` | `daily_health_summaries` | Source for `sleep_total_minutes`, sleep stages (deep/light/rem/awake), sleep score. |
| Stress (all-day) | `client.get_all_day_stress(cdate)` | `stress.json` | `daily_health_summaries` | Newer endpoint that bundles all-day stress with body-battery context. Prefer over the older `get_stress_data(cdate)`. |
| Body Battery | `client.get_body_battery(cdate)` | `body-battery.json` | `daily_health_summaries` | Signature: `get_body_battery(startdate, enddate=None)`. Pass the same date for a single day → returns a 1-element list. |
| Training readiness (morning) | `client.get_morning_training_readiness(cdate)` | `training-readiness.json` | `daily_health_summaries.garmin_training_readiness` | Returns `None` if no morning reading was recorded. Falls back to `get_training_readiness(cdate)` for the latest-of-day reading. |
| Training status | `client.get_training_status(cdate)` | `training-status.json` | `daily_health_summaries.garmin_training_status` | Provides load focus, acute/chronic load, productive/maintenance/etc. status. |
| VO2 max | `client.get_max_metrics(cdate)` | `max-metrics.json` | `daily_health_summaries.vo2max` | One endpoint covers VO2max running + cycling + heat/altitude acclimation. Pluck the running VO2max for the daily-readiness signal. |
| Activities list (per day) | `client.get_activities_fordate(fordate)` | `activities.json` | `activities` | Returns a single dict keyed by date; iterate `["ActivitiesForDay"]["payload"]`. For a range, use `get_activities_by_date(startdate, enddate)` instead. |
| Activity details | `client.get_activity_details(activity_id, maxchart=2000, maxpoly=4000)` | `activity-details/<id>.json` | `activities` + `activity_laps` + `activity_samples` | One file per activity. `maxpoly=4000` keeps the polyline at a manageable size — we further downsample to ~5s in canonical (see `project_decisions.md` 2026-05-09 GPS ADR). |
| Activity splits | `client.get_activity_splits(activity_id)` | `activity-splits/<id>.json` | `activity_laps` | Optional — already embedded in `activity_details`; pull separately only if Garmin truncates the embedded splits. |
| Body composition (scale) | `client.get_body_composition(cdate, cdate)` | `body-composition.json` | `body_metrics` | Signature: `get_body_composition(startdate, enddate=None)`. Pass the same date for a single day. Returns `{}` when no scale data exists for that day — treat as "not measured," not error. |
| Body weight (daily weigh-ins) | `client.get_daily_weigh_ins(cdate)` | `weigh-ins.json` | `body_metrics` | Use when `get_body_composition` is empty but a manual weigh-in still exists. |

## Auth methods (Phase 1)

| Need | Method | Notes |
| --- | --- | --- |
| Initial login (with token persistence) | `client.login(tokenstore=<path>)` | Returns `(refresh_token, mfa_state)`. If MFA is required, the second tuple value is non-`None` and must be passed back via `resume_login`. |
| Resume after MFA prompt | `client.resume_login(client_state, mfa_code)` | Use after the user supplies the 6-digit MFA code. |
| Logout | `client.logout()` | No-op-safe; call before deleting tokens. |

Token cache directory: `~/.athleteos/garmin/tokens` (configured via `GARMINTOKENS` env var; the worker also accepts `~/.garminconnect` as a fallback for compatibility with stock python-garminconnect users). See `WorkerConfig` in `apps/garmin-sync/athleteos_garmin_sync/config.py`.

## Operational notes

- **Rate limits.** No documented hard limit on the public Connect endpoints, but Garmin throttles aggressively on bursts. Sync today + range backfills should sleep ~1–3s between calls and never parallelize across data types for the same date.
- **Empty vs error.** Most endpoints return `{}` or `None` for "no data this day" rather than raising. The normalizer must treat absence as a separate state from network/auth errors. Pydantic snapshot models will accept optional fields; the canonical layer decides whether to write a row.
- **Auth errors.** `garth.exc.GarthHTTPError` is the typical raised exception (HTTP 401/403). Wrap in a typed worker exception so the CLI exits cleanly without leaking the underlying request.

## When you fill a row

1. **Verify against an installed copy** — re-run the introspection script before bumping the dependency.
2. Add a one-line note about quirks (rate-limit, device-specific availability, missing-data behavior).
3. Run `uv run pytest -k "method_map"` once adapter tests exist (Phase 1 deliverable).

(don't assume API names. Stop, check, document.)
