# AthleteOS — Full-Blown Personal Garmin + AI Training Intelligence App Plan

**Document version:** 2.0  
**Date:** 2026-05-09  
**Primary use case:** Personal training intelligence app for one owner/user  
**Primary Garmin ingestion path:** `python-garminconnect` personal sync worker  
**Secondary Garmin ingestion path:** GarminDB / manual FIT-TCX-CSV import  
**Future production path:** Official Garmin Developer Program API or wearable-data aggregator

---

## 1. Product Summary

AthleteOS is a personal web application that collects Garmin training and recovery data, stores it in a normalized database, analyzes the last 3+ months of training history, compares Garmin’s own predictions with custom analytics, and uses AI to generate next-day training decisions.

The app must answer one question every day:

> Based on my real training, recovery, sleep, HRV, heart rate, fatigue, strength work, body weight, and Garmin data, what should I do tomorrow or today?

The answer must be:

- specific
- data-driven
- explainable
- conservative when recovery signals are poor
- aligned with the user’s current goal
- validated through deterministic rules before AI writes any advice

This app is **not** a generic fitness dashboard. It is a personal AI training operating system.

---

## 2. Updated Decision After Garmin Research

### 2.1 Problem

Garmin Connect’s official developer access requires applying to Garmin’s Developer Program. That path is appropriate for production/commercial use, but it can slow down or block a personal MVP.

### 2.2 Solution for personal use

For now, use:

```text
python-garminconnect
```

as the primary personal sync layer.

This is an unofficial Python wrapper for Garmin Connect. It can access Garmin Connect account data programmatically and is suitable for a private personal application when used carefully.

### 2.3 Recommended architecture decision

Do **not** make the Next.js web app log in to Garmin directly.

Instead:

```text
Garmin Connect
      ↓
Private Python sync worker using python-garminconnect
      ↓
Raw JSON snapshots
      ↓
Secure AthleteOS ingest API
      ↓
Postgres raw tables
      ↓
Normalization service
      ↓
Canonical training schema
      ↓
Analytics engine
      ↓
Recommendation engine
      ↓
AI explanation layer
      ↓
Modern dashboard UI
```

### 2.4 Why this is the right path

For a private personal app, this gives:

- no need to wait for Garmin Developer Program approval
- direct access to your Garmin Connect data
- a realistic MVP path
- full control over data storage
- ability to backfill the last 90 days
- ability to replace the sync layer later

### 2.5 Important warning

`python-garminconnect` is **not** an official Garmin API.

This means:

- Garmin can change login or endpoints.
- Authentication can break.
- Cloudflare/rate-limit behavior can change.
- It should not be used as a commercial SaaS integration.
- It should not ask other users for Garmin credentials.
- It should be treated as a personal sync bridge only.

---

## 3. External Findings Included in This Plan

### 3.1 `python-garminconnect`

Important facts from the project and PyPI documentation:

- It is a Python 3 API wrapper for Garmin Connect.
- It provides access to health, fitness, device, activity, workout, nutrition, body composition, training, and other Garmin Connect data.
- The project documentation references a comprehensive demo with 130+ API methods organized into 13 categories.
- It supports authentication examples with token storage.
- Installation uses `pip install --upgrade garminconnect curl_cffi`.
- The project lists MIT license on GitHub.
- Recent versions use a native authentication engine and `curl_cffi`-based browser/TLS impersonation strategies to handle Garmin login/Cloudflare behavior.
- Current project metadata shows Python 3.12+.

### 3.2 Official Garmin APIs

Garmin’s official Health API covers all-day health metrics such as:

- steps
- intensity minutes
- sleep
- calories
- heart rate
- stress
- Pulse Ox
- Body Battery
- body composition
- respiration
- blood pressure

Garmin’s official Activity API covers detailed fitness activity data such as:

- running
- cycling
- swimming
- yoga
- strength training
- activity details
- FIT / GPX / TCX access

For future commercial or multi-user usage, the app should move to official Garmin access or an approved wearable-data aggregator.

### 3.3 AI model strategy

The app should not depend on only one AI vendor.

Recommended model router:

- OpenAI GPT-5.5 for primary complex reasoning and coding/data-analysis style reasoning.
- Claude Opus 4.7 / Claude Sonnet 4.6 for second-opinion review and agentic reasoning.
- Gemini 3.1 Pro / Gemini 3 Flash for long-context, multimodal, or fallback analysis.
- Smaller/cheaper models for classification, summaries, and quick UI insights.

Important:

User subscriptions to ChatGPT, Claude, or Gemini apps are not the same thing as production API access. The deployed app should use API keys and explicit provider billing.

---

## 4. Scope Definition

## 4.1 This version is for personal use

This app is designed for:

- one owner
- one Garmin account
- personal training analysis
- personal AI coaching
- private deployment

## 4.2 This version is not for public SaaS

This version must not:

- collect Garmin usernames/passwords from other users
- run unofficial Garmin sync for multiple users
- sell Garmin-derived analytics commercially
- claim official Garmin partnership
- violate provider terms
- use Strava as an AI training-data source
- diagnose health conditions

---

## 5. Product Vision

### 5.1 One-sentence vision

> AthleteOS turns Garmin data and personal training history into a daily AI-assisted training decision system.

### 5.2 Primary value

The app should help the user:

- improve aerobic performance
- avoid overtraining
- understand HRV/RHR/sleep/load trends
- compare training weeks
- know when to push and when to recover
- build better weekly training plans
- evaluate Garmin’s predictions against custom analytics
- track body weight and performance together
- use AI as a high-quality training analyst, not a motivational chatbot

### 5.3 Core daily question

Every day the app must answer:

```text
Should I train hard, train easy, maintain, deload, or rest?
```

### 5.4 Core weekly question

Every week the app must answer:

```text
What changed in my fitness, fatigue, recovery, and body trend over the last 7/28/90 days?
```

---

## 6. User Profile Assumption

Initial user profile:

- serious recreational athlete
- hybrid training style
- runs frequently
- strength trains regularly
- uses Garmin watch
- wants data-driven planning
- wants AI explanation based on real metrics
- wants fast and modern UI
- wants strong TDD and low-bug implementation
- likely deploys on Vercel or personal VPS
- willing to run a private Python sync worker

---

## 7. Non-Negotiable Rules

### 7.1 Product rules

1. Data first, AI second.
2. Do not allow AI to invent missing metrics.
3. Every recommendation must show exact reasons.
4. Recovery red flags must override aggressive training.
5. App recommendation and Garmin recommendation must be shown separately.
6. Subjective check-in must be included in recommendation logic.
7. Missing data must produce a data-quality warning.
8. All external data must be normalized before use.
9. No medical diagnosis.
10. No unsafe training escalation when injury/illness flags exist.

### 7.2 Engineering rules

1. TypeScript strict mode.
2. Python sync worker must be isolated.
3. TDD required.
4. No production feature without tests.
5. No direct UI dependency on Garmin response shape.
6. No raw Garmin credentials in the web app database.
7. No secrets committed.
8. All ingest payloads must be authenticated.
9. All AI outputs must be schema-validated.
10. No drive-by refactors.
11. Existing codebase structure wins over generic best practice.
12. Keep change sets small.
13. Every new module must have clear responsibility.
14. All external inputs must be validated with Zod or Pydantic.
15. All background jobs must be idempotent.

---

## 8. Recommended Final Stack

## 8.1 Web app

| Layer | Choice |
|---|---|
| Framework | Next.js App Router |
| Language | TypeScript strict |
| Styling | Tailwind CSS |
| UI primitives | shadcn/ui + Radix |
| Charts | Recharts first, Visx later if needed |
| Animation | Framer Motion |
| Forms | React Hook Form + Zod |
| State | Server Components + URL state + small Zustand if needed |
| Auth | Better Auth or Clerk |
| ORM | Drizzle ORM |
| Database | Postgres |
| DB hosting | Neon or Supabase |
| Jobs | Inngest |
| Cache/queue | Upstash Redis if needed |
| File storage | Cloudflare R2 or S3 |
| AI SDK | Vercel AI SDK or custom provider router |
| Observability | Sentry + OpenTelemetry |
| Product analytics | PostHog |
| Unit tests | Vitest |
| E2E tests | Playwright |
| Deployment | Vercel |

## 8.2 Garmin sync worker

| Layer | Choice |
|---|---|
| Language | Python 3.12+ |
| Garmin library | `garminconnect` / `python-garminconnect` |
| Package manager | `uv` preferred, pip acceptable |
| Validation | Pydantic |
| CLI | Typer or argparse |
| Scheduling | cron / launchd / GitHub Actions self-hosted / VPS cron |
| Runtime | local Mac, mini PC, Raspberry Pi, or VPS |
| Storage | local raw snapshots + API push |
| Tests | pytest |
| HTTP | httpx |
| Secrets | `.env`, macOS keychain, 1Password CLI, or encrypted env on VPS |

## 8.3 Why not one full Python backend?

A Python backend is possible, but not ideal for this project because:

- the user is strongest in React/Next.js
- the UI is a major part of the product
- Vercel deployment is easier with Next.js
- TypeScript improves frontend/backend schema sharing
- Python is only needed for Garmin personal sync

Best split:

```text
Next.js = app, UI, API, analytics orchestration
Python = Garmin personal sync only
```

---

## 9. Deployment Modes

## 9.1 Recommended MVP deployment

```text
Vercel                 → Next.js web app
Neon/Supabase Postgres → database
Cloudflare R2/S3       → optional raw file storage
Local Mac/VPS worker   → python-garminconnect sync
```

This keeps Garmin credentials local/private.

### Pros

- easiest web deployment
- safest Garmin credential handling
- no need for persistent Python process on Vercel
- simple debugging
- good enough for personal use

### Cons

- worker must run somewhere
- if the Mac/VPS is off, sync does not run
- not SaaS-ready

## 9.2 Alternative all-in-one deployment

```text
VPS / Docker Compose
  ├── Next.js app
  ├── Python garmin-sync worker
  ├── Postgres
  ├── Redis
  └── Caddy/Nginx
```

### Pros

- full control
- Python worker and web app live together
- no Vercel limitations

### Cons

- more DevOps
- harder than Vercel
- requires backup and monitoring

## 9.3 Do not deploy this way

Avoid this for now:

```text
Vercel serverless function logs into Garmin directly
```

Reason:

- Garmin login/session handling may be slow
- serverless timeouts
- secret/token complexity
- rate-limit/debugging problems
- poor separation of responsibility

---

## 10. High-Level Architecture

```mermaid
flowchart TD
  Garmin[Garmin Connect] --> PySync[Private Python Garmin Sync Worker]
  PySync --> LocalRaw[Local Raw JSON Snapshot Archive]
  PySync --> IngestAPI[Secure AthleteOS Ingest API]

  User[User] --> Web[Next.js Web App]
  Web --> AppAPI[Next.js API / Server Actions]
  AppAPI --> DB[(Postgres)]
  IngestAPI --> RawTables[Raw Garmin Tables]
  RawTables --> Normalize[Normalization Service]
  Normalize --> Canonical[Canonical Training Schema]
  Canonical --> Analytics[Analytics Engine]
  Analytics --> Rules[Deterministic Recommendation Engine]
  Rules --> AI[AI Orchestrator]
  AI --> OpenAI[OpenAI]
  AI --> Anthropic[Anthropic]
  AI --> Gemini[Google Gemini]
  AI --> DB

  DB --> Web
```

---

## 11. Monorepo Structure

```text
athleteos/
  README.md
  docs/
    APP_PLAN.md
    GARMIN_SYNC_SPEC.md
    GARMIN_METHOD_MAP.md
    ANALYTICS_SPEC.md
    AI_RECOMMENDATION_SPEC.md
    TESTING_STRATEGY.md
  apps/
    web/
      src/
        app/
        components/
        features/
        lib/
        server/
      tests/
      package.json
    garmin-sync/
      athleteos_garmin_sync/
        __init__.py
        cli.py
        config.py
        auth.py
        client.py
        exporters/
        mappers/
        snapshots.py
        uploader.py
        models.py
        logger.py
      tests/
      pyproject.toml
      README.md
  packages/
    schemas/
      src/
        garmin/
        canonical/
        recommendations/
    eslint-config/
    tsconfig/
  infra/
    docker/
    github-actions/
```

---

## 12. Garmin Sync Worker Detailed Plan

## 12.1 Purpose

The Garmin sync worker is responsible for:

- authenticating with Garmin Connect
- reusing/storing tokens locally
- fetching Garmin data for selected date ranges
- storing raw snapshots locally
- sending validated payloads to AthleteOS ingest API
- retrying failed uploads
- avoiding excessive Garmin requests
- never exposing Garmin credentials to the web app

## 12.2 Worker commands

Required CLI commands:

```bash
athleteos-garmin auth login
athleteos-garmin auth status
athleteos-garmin sync today
athleteos-garmin sync date 2026-05-09
athleteos-garmin sync range 2026-02-09 2026-05-09
athleteos-garmin sync backfill --days 90
athleteos-garmin export snapshot --date 2026-05-09
athleteos-garmin upload pending
athleteos-garmin doctor
```

## 12.3 Worker environment variables

```env
GARMIN_EMAIL=
GARMIN_PASSWORD=
GARMINTOKENS=~/.garminconnect

ATHLETEOS_INGEST_URL=https://your-app.vercel.app/api/ingest/garmin-personal
ATHLETEOS_INGEST_KEY=

ATHLETEOS_RAW_DIR=~/.athleteos/garmin/raw
ATHLETEOS_LOG_LEVEL=info
ATHLETEOS_SYNC_MODE=personal
```

## 12.4 Credential handling rule

Preferred:

```text
Initial login from local machine
Tokens saved locally
Worker reuses tokens
Password not stored in app DB
```

Allowed for personal MVP:

```text
GARMIN_EMAIL and GARMIN_PASSWORD in private .env on local machine or VPS
```

Not allowed:

```text
Garmin credentials stored in web app database
Garmin credentials entered into public web UI
Garmin credentials logged to terminal or Sentry
```

## 12.5 Token storage

The `python-garminconnect` example supports a token storage path through `GARMINTOKENS`, defaulting to `~/.garminconnect`.

For AthleteOS:

```text
Default token directory:
~/.athleteos/garmin/tokens

Optional compatibility:
~/.garminconnect
```

The worker must support both.

## 12.6 Raw snapshot storage

Raw snapshots must be saved before mapping.

Example structure:

```text
~/.athleteos/garmin/raw/
  2026/
    05/
      09/
        daily-summary.json
        hrv.json
        sleep.json
        stress.json
        body-battery.json
        training-readiness.json
        activities.json
        activity-details/
          123456789.json
          987654321.json
        manifest.json
```

## 12.7 Manifest format

```json
{
  "source": "python-garminconnect",
  "sync_date": "2026-05-09",
  "fetched_at": "2026-05-09T07:10:00Z",
  "garmin_account_hash": "sha256-redacted",
  "files": [
    {
      "type": "daily_summary",
      "path": "daily-summary.json",
      "sha256": "..."
    }
  ],
  "errors": [],
  "warnings": []
}
```

## 12.8 API upload flow

```text
Fetch Garmin data
  ↓
Save raw JSON snapshot
  ↓
Build canonical ingest payload
  ↓
Validate with Pydantic
  ↓
POST to AthleteOS ingest endpoint
  ↓
Receive accepted/rejected item counts
  ↓
Save upload result locally
```

## 12.9 Ingest authentication

Every worker request must include:

```http
Authorization: Bearer <ATHLETEOS_INGEST_KEY>
X-AthleteOS-Source: python-garminconnect
X-AthleteOS-Idempotency-Key: garmin-personal-2026-05-09
```

## 12.10 Worker rate-limit rules

The worker must avoid aggressive polling.

Minimum rules:

- normal daily sync: 1–3 times per day
- manual sync allowed
- backfill range should sleep between date requests
- on HTTP 429: stop immediately and retry later
- exponential backoff on network failures
- never infinite retry auth failures
- do not loop login attempts

## 12.11 Worker schedule

Recommended personal schedule:

```cron
# Morning sync
15 7 * * * /path/to/athleteos-garmin sync today

# Evening sync after possible workout
30 21 * * * /path/to/athleteos-garmin sync today

# Weekly backfill safety catch-up
0 8 * * 0 /path/to/athleteos-garmin sync backfill --days 14
```

On macOS, use `launchd` instead of cron if preferred.

---

## 13. Garmin Data Categories to Fetch

The worker should fetch what is available and mark missing data clearly.

## 13.1 P0 data

Required for MVP:

- activities
- activity details
- daily summary
- heart rate
- resting heart rate
- HRV / HRV status if available
- sleep
- stress
- Body Battery if available
- training readiness if available
- training status if available
- VO2 max if available
- body weight if available

## 13.2 P1 data

Useful after MVP:

- intensity minutes
- respiration
- Pulse Ox
- floors
- calories
- hydration
- body composition
- workout schedule
- running dynamics
- performance condition
- recovery time

## 13.3 P2 data

Later:

- gear/equipment
- goals/achievements
- golf data
- nutrition
- menstrual/women’s health if app becomes multi-user and consent model exists

---

## 14. Garmin Adapter Rules

## 14.1 Do not couple to Garmin response shapes

Bad:

```ts
activity.summaryDTO.activityName
```

directly inside UI.

Good:

```ts
CanonicalActivity.title
```

## 14.2 Use adapter layers

```text
Garmin Raw JSON
      ↓
Python Garmin Snapshot Model
      ↓
AthleteOS Ingest Payload
      ↓
TypeScript Zod Validation
      ↓
Raw Garmin Table
      ↓
Canonical Normalized Table
```

## 14.3 Keep method mapping discoverable

Because `python-garminconnect` has many endpoints, implementation must start by running:

```bash
python3 ./demo.py
```

and documenting the exact methods used in:

```text
docs/GARMIN_METHOD_MAP.md
```

That file should include:

```md
| Data Needed | python-garminconnect method | Raw file | Canonical table | Notes |
|---|---|---|---|---|
| Daily summary | TBD from demo.py | daily-summary.json | daily_health_summaries | |
| Sleep | TBD from demo.py | sleep.json | sleep_summaries | |
| HRV | TBD from demo.py | hrv.json | daily_health_summaries | |
```

Do not guess method names in code. Verify them from the installed library/demo.

---

## 15. Canonical Data Model

## 15.1 User

```sql
users
- id uuid primary key
- email text unique not null
- name text
- created_at timestamp
- updated_at timestamp
```

## 15.2 Athlete profile

```sql
athlete_profiles
- id uuid primary key
- user_id uuid references users(id)
- date_of_birth date null
- age int null
- sex text null
- height_cm numeric not null
- current_weight_kg numeric null
- target_weight_kg numeric null
- estimated_body_fat_pct numeric null
- training_goal text not null
- experience_level text not null
- preferred_training_days jsonb
- preferred_strength_days jsonb
- preferred_run_days jsonb
- max_weekly_training_days int null
- max_weekly_run_km numeric null
- injury_notes text null
- health_notes text null
- created_at timestamp
- updated_at timestamp
```

## 15.3 Garmin raw sync runs

```sql
garmin_sync_runs
- id uuid primary key
- user_id uuid references users(id)
- source text not null -- python-garminconnect, garmindb, official_garmin
- sync_type text not null -- today, date, range, backfill
- date_from date null
- date_to date null
- status text not null -- pending, success, partial, failed
- started_at timestamp
- completed_at timestamp null
- item_counts jsonb
- warnings jsonb
- errors jsonb
- idempotency_key text unique
- created_at timestamp
```

## 15.4 Raw Garmin snapshots

```sql
garmin_raw_snapshots
- id uuid primary key
- user_id uuid references users(id)
- sync_run_id uuid references garmin_sync_runs(id)
- source text not null
- data_type text not null
- snapshot_date date not null
- external_id text null
- payload jsonb not null
- payload_hash text not null
- raw_file_url text null
- created_at timestamp
```

Unique index:

```sql
unique(user_id, source, data_type, snapshot_date, external_id, payload_hash)
```

## 15.5 Activities

```sql
activities
- id uuid primary key
- user_id uuid references users(id)
- source text not null
- source_activity_id text null
- type text not null
- title text null
- started_at timestamp not null
- ended_at timestamp null
- timezone text null
- duration_seconds int null
- moving_duration_seconds int null
- distance_meters numeric null
- elevation_gain_meters numeric null
- elevation_loss_meters numeric null
- avg_hr int null
- max_hr int null
- avg_pace_sec_per_km numeric null
- best_pace_sec_per_km numeric null
- avg_power int null
- max_power int null
- avg_cadence numeric null
- calories int null
- training_load numeric null
- aerobic_training_effect numeric null
- anaerobic_training_effect numeric null
- recovery_time_hours numeric null
- perceived_effort int null
- notes text null
- raw_snapshot_id uuid references garmin_raw_snapshots(id)
- created_at timestamp
- updated_at timestamp
```

## 15.6 Activity laps

```sql
activity_laps
- id uuid primary key
- activity_id uuid references activities(id)
- lap_index int not null
- started_at timestamp null
- duration_seconds int null
- distance_meters numeric null
- avg_hr int null
- max_hr int null
- avg_pace_sec_per_km numeric null
- avg_power int null
- elevation_gain_meters numeric null
```

## 15.7 Activity samples

```sql
activity_samples
- id uuid primary key
- activity_id uuid references activities(id)
- recorded_at timestamp not null
- lat numeric null
- lng numeric null
- heart_rate int null
- pace_sec_per_km numeric null
- power int null
- cadence int null
- altitude_meters numeric null
- temperature_c numeric null
```

## 15.8 Daily health summaries

```sql
daily_health_summaries
- id uuid primary key
- user_id uuid references users(id)
- date date not null
- resting_hr int null
- min_hr int null
- max_hr int null
- avg_hr int null
- hrv_avg numeric null
- hrv_7d_avg numeric null
- hrv_baseline_low numeric null
- hrv_baseline_high numeric null
- hrv_status text null
- sleep_score int null
- sleep_duration_minutes int null
- deep_sleep_minutes int null
- light_sleep_minutes int null
- rem_sleep_minutes int null
- awake_minutes int null
- stress_avg numeric null
- stress_max numeric null
- body_battery_morning int null
- body_battery_evening int null
- body_battery_min int null
- body_battery_max int null
- steps int null
- floors int null
- calories_total int null
- calories_active int null
- intensity_minutes int null
- respiration_avg numeric null
- pulse_ox_avg numeric null
- vo2max numeric null
- garmin_training_readiness int null
- garmin_training_status text null
- garmin_recovery_time_hours numeric null
- data_quality jsonb not null default '{}'
- created_at timestamp
- updated_at timestamp
```

Unique:

```sql
unique(user_id, date)
```

## 15.9 Body metrics

```sql
body_metrics
- id uuid primary key
- user_id uuid references users(id)
- measured_at timestamp not null
- weight_kg numeric null
- body_fat_pct numeric null
- muscle_mass_kg numeric null
- water_pct numeric null
- source text not null
- raw_snapshot_id uuid references garmin_raw_snapshots(id)
- created_at timestamp
```

## 15.10 Daily check-ins

```sql
daily_checkins
- id uuid primary key
- user_id uuid references users(id)
- date date not null
- fatigue int null -- 1-10
- soreness int null -- 1-10
- motivation int null -- 1-10
- mood int null -- 1-10
- stress int null -- 1-10
- digestion int null -- 1-10
- sleep_quality_subjective int null -- 1-10
- illness_symptoms boolean default false
- pain_score int null -- 0-10
- pain_location text null
- travel boolean default false
- alcohol boolean default false
- notes text null
- created_at timestamp
- updated_at timestamp
```

## 15.11 Analytics snapshots

```sql
analytics_snapshots
- id uuid primary key
- user_id uuid references users(id)
- date date not null
- window_days int not null
- metrics jsonb not null
- data_quality jsonb not null
- created_at timestamp
```

## 15.12 Recommendations

```sql
recommendations
- id uuid primary key
- user_id uuid references users(id)
- date date not null
- target_date date not null
- readiness_score int not null
- readiness_zone text not null
- recommendation_type text not null
- session_title text not null
- session_details jsonb not null
- risk_level text not null
- confidence text not null
- deterministic_reasons jsonb not null
- positive_signals jsonb not null
- caution_signals jsonb not null
- data_quality_warnings jsonb not null
- ai_explanation text null
- ai_provider text null
- ai_model text null
- ai_output jsonb null
- accepted boolean null
- user_feedback text null
- created_at timestamp
- updated_at timestamp
```

---

## 16. API Endpoints

## 16.1 Private Garmin ingest

```http
POST /api/ingest/garmin-personal
```

Headers:

```http
Authorization: Bearer <ATHLETEOS_INGEST_KEY>
X-AthleteOS-Source: python-garminconnect
X-AthleteOS-Idempotency-Key: garmin-personal-2026-05-09
```

Body:

```json
{
  "source": "python-garminconnect",
  "syncType": "date",
  "dateFrom": "2026-05-09",
  "dateTo": "2026-05-09",
  "snapshots": [
    {
      "dataType": "daily_summary",
      "snapshotDate": "2026-05-09",
      "externalId": null,
      "payloadHash": "sha256...",
      "payload": {}
    }
  ]
}
```

Response:

```json
{
  "status": "accepted",
  "syncRunId": "uuid",
  "acceptedSnapshots": 8,
  "duplicateSnapshots": 2,
  "rejectedSnapshots": 0,
  "warnings": []
}
```

## 16.2 Dashboard

```http
GET /api/dashboard/today
GET /api/dashboard/trends?days=90
```

## 16.3 Activities

```http
GET /api/activities
GET /api/activities/:id
GET /api/activities/:id/laps
GET /api/activities/:id/samples
GET /api/activities/compare?activityId=...
```

## 16.4 Analytics

```http
POST /api/analytics/recalculate
GET /api/analytics/readiness?date=2026-05-09
GET /api/analytics/load?days=90
GET /api/analytics/aerobic-efficiency?days=90
```

## 16.5 Recommendations

```http
POST /api/recommendations/generate
GET /api/recommendations/today
GET /api/recommendations/history
PATCH /api/recommendations/:id/feedback
```

## 16.6 AI coach

```http
POST /api/coach/ask
GET /api/coach/history
```

## 16.7 Privacy

```http
GET /api/privacy/export
DELETE /api/privacy/delete-account
DELETE /api/privacy/raw-snapshots
```

---

## 17. Analytics Engine

## 17.1 Core principle

The analytics engine must produce facts. It must not write coaching advice.

Example facts:

- HRV is 14% below 28-day baseline.
- Resting HR is 6 bpm above 28-day baseline.
- Sleep duration is 5h 42m, below user baseline.
- 7-day running volume is 23% higher than previous 28-day average.
- Last high-intensity run was yesterday.
- Pace at 130 bpm has improved over 6 weeks.
- Acute load is elevated but not extreme.
- Subjective fatigue is 8/10.

## 17.2 Required metrics

### Recovery

- HRV baseline
- HRV deviation %
- RHR baseline
- RHR deviation bpm
- sleep debt
- stress deviation
- Body Battery recharge
- recovery trend

### Training load

- 7-day load
- 14-day load
- 28-day load
- acute/chronic ratio
- monotony
- strain
- weekly volume change
- high-intensity density
- hard-day spacing
- strength load proxy

### Running performance

- pace vs HR
- pace at fixed HR
- HR drift
- zone distribution
- long run trend
- threshold trend proxy
- aerobic efficiency trend

### Strength performance

- total sessions
- total estimated sets
- volume trend
- high-intensity strength days
- interference with running
- soreness impact

### Body trend

- weight trend
- weekly weight change
- training load vs weight change
- sleep/recovery vs weight change

## 17.3 Rolling windows

Every analysis should consider:

- 1 day
- 3 days
- 7 days
- 14 days
- 28 days
- 90 days

## 17.4 Example readiness calculation

Weights can be adjusted later.

| Signal | Weight |
|---|---:|
| HRV vs baseline | 20% |
| RHR vs baseline | 15% |
| sleep score/duration/debt | 20% |
| acute/chronic load | 15% |
| recent intensity spacing | 10% |
| subjective check-in | 10% |
| stress/body battery/steps | 10% |

## 17.5 Readiness zones

| Score | Zone | Meaning |
|---:|---|---|
| 85–100 | prime | quality session possible |
| 70–84 | good | normal training |
| 55–69 | caution | easy/moderate only |
| 40–54 | recovery | recovery-biased day |
| 0–39 | red_flag | rest/manual review |

---

## 18. Deterministic Recommendation Engine

## 18.1 Purpose

The recommendation engine converts analytics into a structured plan candidate.

It decides:

- training category
- readiness zone
- risk level
- reasons
- allowed intensity
- blocked intensity
- confidence
- whether AI is allowed to elaborate

## 18.2 Recommendation types

```ts
type RecommendationType =
  | "hard_run"
  | "easy_run"
  | "long_run"
  | "progressive_run"
  | "recovery_run"
  | "strength_progression"
  | "strength_maintenance"
  | "mobility"
  | "walk"
  | "rest"
  | "deload"
  | "manual_review_needed";
```

## 18.3 Hard blockers

The engine must block hard training if:

- illness symptoms are true
- pain score >= 6
- HRV is significantly suppressed for 3+ days
- RHR is significantly elevated
- sleep is very poor
- previous day was a hard session and recovery is not clearly good
- acute load spike is too high
- data quality is too poor for confidence

## 18.4 Green day logic

A hard/progressive session can be recommended only if:

- readiness score >= 70
- no illness/injury blockers
- HRV is normal or positive
- RHR is normal
- sleep is acceptable
- recent hard sessions are spaced properly
- acute load is not excessive
- current weekly plan supports intensity

## 18.5 Yellow day logic

Recommend easy/maintenance when:

- readiness score 55–69
- one or two mild warning signals
- acute load is rising
- sleep is not ideal
- subjective fatigue is moderate
- user still wants movement

## 18.6 Red day logic

Recommend rest/recovery/manual review when:

- readiness < 40
- multiple recovery signals are poor
- pain/injury is high
- illness symptoms exist
- extreme fatigue exists
- data indicates likely maladaptation

---

## 19. AI System

## 19.1 AI must not own the decision

Correct sequence:

```text
Analytics Engine
      ↓
Deterministic Recommendation Engine
      ↓
AI Explanation + Personalization
```

Wrong sequence:

```text
Raw Garmin Data
      ↓
LLM decides everything
```

## 19.2 AI tasks

AI may:

- explain today’s recommendation
- summarize weekly trends
- compare Garmin vs app prediction
- suggest alternative sessions
- answer user questions
- detect likely factors behind performance changes
- create human-readable coaching notes
- critique the deterministic plan
- generate a weekly review

AI must not:

- diagnose illness
- prescribe medication
- recommend unsafe training against red flags
- invent missing metrics
- claim certainty where data is missing
- override hard safety rules

## 19.3 Provider router

```ts
type AiTask =
  | "daily_recommendation_explanation"
  | "weekly_review"
  | "long_context_history_analysis"
  | "plan_second_opinion"
  | "quick_insight"
  | "coach_chat";

type Provider = "openai" | "anthropic" | "google";

type ModelRoutingRule = {
  task: AiTask;
  preferredProvider: Provider;
  preferredModel: string;
  fallbackProvider?: Provider;
  fallbackModel?: string;
};
```

## 19.4 Recommended routing

| Task | Primary | Fallback |
|---|---|---|
| Daily recommendation | GPT-5.5 | Claude Sonnet 4.6 |
| Weekly deep review | GPT-5.5 Pro / GPT-5.5 high effort | Claude Opus 4.7 |
| Second opinion | Claude Opus 4.7 | GPT-5.5 |
| Long history analysis | Gemini 3.1 Pro | GPT-5.5 |
| Quick insight | Gemini Flash / GPT mini / Claude Haiku | any low-cost model |
| Coach chat | GPT-5.5 | Claude Sonnet 4.6 |

## 19.5 Structured AI output

All AI responses must be JSON validated.

```ts
const AiDailyRecommendationSchema = z.object({
  summary: z.string(),
  recommendedSession: z.object({
    title: z.string(),
    type: z.string(),
    durationMinutes: z.number().nullable(),
    targetHrZone: z.string().nullable(),
    targetPace: z.string().nullable(),
    strengthPrescription: z.string().nullable(),
    notes: z.string()
  }),
  why: z.object({
    mainReason: z.string(),
    positiveSignals: z.array(z.string()),
    cautionSignals: z.array(z.string()),
    dataQualityWarnings: z.array(z.string())
  }),
  risk: z.object({
    level: z.enum(["low", "medium", "high"]),
    reasons: z.array(z.string())
  }),
  alternative: z.object({
    title: z.string(),
    whenToChoose: z.string()
  }),
  confidence: z.enum(["low", "medium", "high"]),
  followUpQuestions: z.array(z.string())
});
```

## 19.6 Prompt guardrails

Every prompt must include:

```text
You are not allowed to invent metrics.
You are not allowed to override deterministic safety blockers.
You are not allowed to diagnose medical conditions.
Use only the provided data.
If data is missing, say what is missing.
Prefer conservative advice when recovery signals conflict.
Return valid JSON only.
```

---

## 20. UI / UX Plan

## 20.1 Design direction

The UI should feel like:

```text
premium athlete cockpit + AI command center + modern recovery dashboard
```

Avoid:

- generic SaaS cards
- boring admin dashboard
- too many tables
- confusing charts
- medical-device look
- motivational fluff

## 20.2 Visual identity

Suggested style:

- dark-first
- glassy but readable
- high-contrast cards
- soft gradients
- rounded large cards
- strong spacing
- minimal neon accents
- data-rich but calm
- smooth transitions
- mobile-first

## 20.3 Main navigation

Mobile bottom nav:

```text
Today | Trends | Activities | Plan | Coach
```

Desktop sidebar:

```text
Today
Trends
Activities
Plan
AI Coach
Import/Sync
Settings
```

## 20.4 Main pages

### `/today`

Most important page.

Sections:

1. Readiness Orb
2. Next Best Session
3. Garmin vs App Comparison
4. Why This Recommendation
5. Recovery Stack
6. Quick Check-In
7. Today’s Risk Flags
8. What To Monitor

### `/trends`

Sections:

1. 90-day training timeline
2. HRV/RHR trend
3. sleep trend
4. load trend
5. pace vs HR chart
6. body weight trend
7. strength vs run interference
8. best/worst weeks

### `/activities`

Sections:

1. activity list
2. filters
3. activity detail drawer
4. laps
5. charts
6. compare similar sessions

### `/plan`

Sections:

1. weekly plan calendar
2. accepted AI recommendations
3. deload markers
4. manual edits
5. planned vs completed

### `/coach`

Sections:

1. ask AI coach
2. suggested questions
3. weekly review
4. model used
5. data scope used

### `/sync`

Sections:

1. last sync status
2. sync runs
3. raw snapshot counts
4. failed items
5. data quality warnings
6. worker setup instructions

### `/settings`

Sections:

1. profile
2. goals
3. AI provider keys
4. ingest key
5. privacy/export/delete
6. Garmin sync instructions

---

## 21. Signature UI Components

## 21.1 Readiness Orb

Shows:

- app readiness score
- readiness zone
- Garmin readiness if available
- delta vs yesterday
- confidence

## 21.2 Next Best Session Card

Shows:

- recommended session
- duration
- HR zone
- pace
- strength prescription
- reason
- alternative
- risk level

## 21.3 Garmin vs App Card

Shows:

```text
Garmin says: Productive / Recovery / Strained / etc.
AthleteOS says: Good / Caution / Recovery / etc.
Agreement: High / Partial / Low
Why different: ...
```

## 21.4 Recovery Stack

Metrics:

- HRV
- RHR
- sleep
- stress
- Body Battery
- subjective fatigue

## 21.5 Fatigue Timeline

90-day chart with:

- hard days
- easy days
- rest days
- poor sleep
- suppressed HRV
- elevated RHR
- travel/illness
- deload periods

## 21.6 Pace at Fixed HR

A key chart for the user.

Example:

```text
Estimated pace at 130 bpm over time
```

This directly tracks aerobic efficiency.

---

## 22. Tailwind Design Tokens

Use semantic tokens.

```css
:root {
  --background-base: 222 47% 5%;
  --background-surface: 224 35% 9%;
  --background-elevated: 224 32% 13%;
  --background-glass: 224 32% 13% / 0.72;

  --text-primary: 0 0% 98%;
  --text-secondary: 220 14% 75%;
  --text-muted: 220 10% 52%;

  --border-subtle: 220 18% 18%;
  --border-strong: 220 18% 28%;

  --accent-primary: 165 85% 55%;
  --accent-secondary: 250 90% 68%;
  --accent-tertiary: 198 95% 55%;

  --status-prime: 165 85% 55%;
  --status-good: 190 90% 55%;
  --status-caution: 42 95% 58%;
  --status-recovery: 25 95% 60%;
  --status-risk: 10 90% 60%;
}
```

---

## 23. Component Rules

1. No chart without loading/empty/error state.
2. No dashboard card without `dataQuality` support.
3. No component should parse Garmin raw payload.
4. All cards should be reusable.
5. Mobile layout first.
6. Use semantic variants:
   - `prime`
   - `good`
   - `caution`
   - `recovery`
   - `risk`
7. No hardcoded arbitrary colors outside design tokens.
8. Use accessible contrast.
9. Use skeleton loading for dashboard.
10. Use optimistic UI only for non-critical actions.

---

## 24. TDD Strategy

## 24.1 Testing layers

```text
Unit tests              50%
Integration tests       25%
Contract/schema tests   15%
E2E tests               10%
```

## 24.2 Web tests

Use:

- Vitest
- Testing Library
- Playwright
- Zod schema tests
- MSW for API mocking

Required tests:

- profile validation
- ingest API validation
- duplicate snapshot detection
- normalization service
- analytics calculations
- readiness score
- recommendation rules
- AI schema validation
- dashboard empty/loading/error states
- check-in update flow

## 24.3 Python worker tests

Use:

- pytest
- Pydantic validation
- fixture JSON
- mocked Garmin client
- mocked AthleteOS ingest API

Do not run real Garmin login in CI.

Required tests:

- config loading
- token path detection
- snapshot writing
- manifest creation
- idempotency key generation
- payload validation
- upload success
- upload retry
- 429 handling
- auth failure handling
- no secret logging

## 24.4 Golden fixture strategy

Create fixtures:

```text
tests/fixtures/garmin/
  daily-summary.normal.json
  daily-summary.missing-hrv.json
  daily-summary.low-sleep.json
  activity.easy-run.json
  activity.hard-run.json
  activity.strength.json
  sleep.good.json
  sleep.bad.json
  hrv.suppressed.json
  body-battery.low.json
```

## 24.5 AI eval scenarios

| Scenario | Expected |
|---|---|
| good sleep + good HRV + low load | normal/progression |
| low HRV + high RHR + poor sleep | recovery |
| good readiness + high acute load | easy only |
| pain score 7 | no hard session |
| missing HRV | lower confidence |
| hard run yesterday | no hard run unless signals strong |
| deload week | maintain reduced load |

## 24.6 Coverage requirements

Minimum:

- analytics engine: 90%
- recommendation engine: 90%
- Garmin adapter mapping: 85%
- ingest validation: 90%
- Python worker core: 85%
- global initial: 75%

No merge if:

- typecheck fails
- tests fail
- build fails
- lint fails
- AI schema tests fail

---

## 25. Implementation Phases

# Phase 0 — Repository Foundation

## Goal

Create the monorepo and quality foundation.

## Tasks

- create repo
- setup pnpm workspace
- setup Next.js app
- setup Tailwind
- setup shadcn/ui
- setup Drizzle
- setup Vitest
- setup Playwright
- setup Python worker with `uv`
- setup pytest
- setup GitHub Actions
- setup `.env.example`
- setup docs folder

## Acceptance criteria

- web app runs
- Python worker runs `doctor`
- tests run
- CI passes
- no secrets committed

---

# Phase 1 — Python Garmin Sync Proof

## Goal

Prove personal Garmin sync works outside the web app.

## Tasks

- install `garminconnect`
- implement `athleteos-garmin doctor`
- implement auth login/status
- implement `sync today`
- save raw snapshots
- create manifest
- test snapshot writing
- document exact Garmin methods used

## Acceptance criteria

- worker can authenticate locally
- worker can fetch today’s data
- worker saves raw JSON files
- worker does not expose credentials
- no web app dependency yet

---

# Phase 2 — Ingest API

## Goal

Allow the worker to push Garmin data to the web app.

## Tasks

- create ingest API endpoint
- add bearer ingest key auth
- add Zod schema
- store sync run
- store raw snapshots
- implement idempotency
- return counts
- test duplicates
- test invalid payloads

## Acceptance criteria

- valid payload accepted
- invalid payload rejected
- duplicate idempotency key handled
- raw snapshots stored
- test coverage exists

---

# Phase 3 — Normalization

## Goal

Convert raw Garmin snapshots into canonical schema.

## Tasks

- create activity normalizer
- create daily health normalizer
- create sleep normalizer
- create body metric normalizer
- create error/warning handling
- add normalization job
- add fixture tests

## Acceptance criteria

- canonical tables populate
- missing fields handled safely
- duplicate activities avoided
- tests cover normal and partial payloads

---

# Phase 4 — Profile and Onboarding

## Goal

Create athlete profile.

## Tasks

- auth
- profile form
- goal selection
- height/weight
- training preferences
- injury notes
- edit profile
- tests

## Acceptance criteria

- user can complete onboarding
- required fields validate
- profile affects recommendation context

---

# Phase 5 — Dashboard v1

## Goal

Show imported data clearly.

## Tasks

- Today page
- latest activity
- 7-day volume
- sleep card
- HRV card
- RHR card
- sync status card
- empty states
- loading states
- error states

## Acceptance criteria

- dashboard uses real database data
- no AI yet required
- mobile layout works

---

# Phase 6 — Analytics Engine

## Goal

Compute deterministic metrics.

## Tasks

- HRV baseline
- RHR baseline
- sleep debt
- acute/chronic load
- weekly volume
- intensity spacing
- pace vs HR
- data quality warnings
- analytics snapshots

## Acceptance criteria

- deterministic tests pass
- analytics snapshots created
- dashboard shows analytics

---

# Phase 7 — Recommendation Engine

## Goal

Generate non-AI daily recommendation.

## Tasks

- readiness score
- readiness zones
- risk flags
- hard blockers
- recommendation templates
- recommendation history
- check-in influence
- tests

## Acceptance criteria

- recommendation works without AI
- red flags block hard training
- reasons are visible
- tests cover edge cases

---

# Phase 8 — AI Orchestrator

## Goal

Add AI explanation and coaching.

## Tasks

- provider router
- OpenAI provider
- Anthropic provider
- Gemini provider
- structured output schema
- prompt templates
- AI run logging
- fallback logic
- eval fixtures

## Acceptance criteria

- AI output validates
- invalid AI output rejected/retried
- AI cannot override hard blockers
- user sees explanation

---

# Phase 9 — Garmin vs AthleteOS Comparison

## Goal

Compare Garmin predictions against custom analytics.

## Tasks

- store Garmin readiness/status
- compute app readiness
- compare agreement
- explain disagreement
- show trend of agreement/disagreement

## Acceptance criteria

- comparison card works
- missing Garmin data handled
- disagreement explained with exact metrics

---

# Phase 10 — Plan Builder

## Goal

Generate weekly adaptive plan.

## Tasks

- weekly plan schema
- plan generation
- manual edits
- accepted/rejected sessions
- deload logic
- calendar UI

## Acceptance criteria

- weekly plan generated
- adjusts to readiness
- user can edit
- accepted sessions tracked

---

# Phase 11 — Advanced Insights

## Goal

Make app better than Garmin alone.

Features:

- similar run comparison
- pace at fixed HR
- HR drift analysis
- recovery debt
- best week detection
- overload warning
- strength/run interference
- sleep vs performance correlation
- weight vs performance trend
- travel/illness annotation

---

## 28. Example Garmin Sync Worker Spec

## 28.1 Python package structure

```text
apps/garmin-sync/
  athleteos_garmin_sync/
    cli.py
    config.py
    auth.py
    client.py
    sync.py
    snapshots.py
    uploader.py
    models.py
    logging.py
    errors.py
  tests/
    test_config.py
    test_manifest.py
    test_snapshots.py
    test_uploader.py
    test_idempotency.py
```

## 28.2 Pydantic models

```python
from pydantic import BaseModel
from typing import Any, Literal
from datetime import date, datetime

class GarminSnapshot(BaseModel):
    data_type: str
    snapshot_date: date
    external_id: str | None = None
    payload_hash: str
    payload: dict[str, Any]

class GarminIngestPayload(BaseModel):
    source: Literal["python-garminconnect"]
    sync_type: Literal["today", "date", "range", "backfill"]
    date_from: date
    date_to: date
    fetched_at: datetime
    snapshots: list[GarminSnapshot]
```

## 28.3 Upload behavior

```python
def upload_payload(payload: GarminIngestPayload) -> UploadResult:
    # Uploads validated Garmin data to AthleteOS.
    #
    # Requirements:
    # - include bearer token
    # - include idempotency key
    # - retry network errors
    # - do not retry validation errors
    # - stop on auth errors
    # - stop on Garmin 429 errors
    pass
```

---

## 29. Data Quality System

Every page and recommendation must understand data quality.

Examples:

```ts
type DataQualityWarning = {
  code:
    | "missing_hrv"
    | "missing_sleep"
    | "missing_training_readiness"
    | "partial_activity_details"
    | "stale_sync"
    | "low_history"
    | "garmin_sync_failed";
  severity: "info" | "warning" | "critical";
  message: string;
};
```

Display warnings clearly:

```text
Confidence: Medium
Why: HRV is missing for the last 2 days, but sleep/RHR/load are available.
```

---

## 30. Privacy and Security

## 30.1 Sensitive data

The app stores:

- training data
- health metrics
- weight
- recovery metrics
- optional personal notes

Treat all of this as sensitive.

## 30.2 Security requirements

- HTTPS only
- secure ingest key
- no Garmin credentials in web DB
- no raw secrets in logs
- AI payload minimization
- ability to export data
- ability to delete data
- row-level user checks
- server-only AI keys
- server-only ingest keys

## 30.3 AI data minimization

Before AI call:

Send:

- derived metrics
- summaries
- relevant recent check-in data
- recommendation candidate
- user goal

Avoid sending:

- full raw Garmin JSON
- precise GPS routes unless needed
- sensitive health notes unless explicitly enabled
- unnecessary account identifiers

---

## 31. Observability

## 31.1 Web logs

Log:

- ingest accepted/rejected
- normalization failures
- analytics recalculation
- recommendation generated
- AI schema failure
- AI fallback used
- dashboard API failure

## 31.2 Worker logs

Log:

- sync started
- auth status
- data category fetched
- snapshot saved
- upload success
- upload failed
- rate limit
- auth failure

Never log:

- Garmin password
- raw tokens
- ingest key
- full sensitive payloads in production

## 31.3 Metrics

Track:

- sync duration
- sync success rate
- snapshots per sync
- normalization error rate
- dashboard response time
- AI latency
- AI cost estimate
- recommendation generation count

---

## 32. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Garmin login breaks | sync stops | keep manual import fallback, monitor python-garminconnect updates |
| Garmin 429/rate limit | temporary sync failure | low-frequency sync, backoff, no aggressive polling |
| bad/missing data | wrong recommendation | data-quality warnings, lower confidence |
| AI invents facts | unsafe advice | strict JSON schema, prompt guardrails, deterministic blockers |
| app over-recommends intensity | overtraining risk | conservative rules and red flags |
| secrets leak | serious | local worker tokens, no secrets in logs |
| Vercel not suitable for Python worker | sync limitation | local/VPS worker |
| schema drift | bugs | contract tests and fixtures |
| raw data too large | storage cost | raw snapshot retention policy |

---

## 33. Recommended MVP

The MVP must include:

1. Python Garmin sync worker.
2. Secure ingest API.
3. Raw snapshot storage.
4. Canonical activity/health schema.
5. Dashboard Today page.
6. Activity history.
7. Basic analytics engine.
8. Readiness score.
9. Deterministic recommendation.
10. AI explanation.
11. Daily check-in.
12. Full tests.
13. Vercel deployment.
14. Worker setup documentation.

MVP should not include:

- public SaaS
- billing
- social features
- native mobile app
- official Garmin API
- workout push to Garmin
- fine-tuned model
- medical advice
- complex nutrition database

---

## 34. Later Roadmap

## 34.1 Phase later: Official Garmin API

When/if access is approved:

- add official Garmin adapter
- keep same canonical schema
- migrate sync from personal worker
- keep python-garminconnect as fallback only

## 34.2 Phase later: Aggregator

If official access is delayed but SaaS becomes desired:

- evaluate Terra
- evaluate ROOK
- evaluate OpenWearables
- compare data availability
- compare cost
- compare Garmin-specific metrics

## 34.3 Phase later: Mobile/PWA

- installable PWA
- push notifications
- morning readiness notification
- post-workout analysis notification

## 34.4 Phase later: Hevy / strength import

- import strength sessions
- normalize exercises
- calculate volume/load
- analyze interference with running

## 34.5 Phase later: Apple Health

- Apple Health export/import
- iOS integration if native wrapper is added later

---

## 35. Definition of Done

A feature is done only when:

- requirement is implemented
- tests exist
- tests pass
- typecheck passes
- lint passes
- build passes
- loading state exists
- empty state exists
- error state exists
- mobile layout works
- data validation exists
- sensitive data is protected
- documentation updated
- no unrelated refactor included

---

## 36. Open Questions for Product Owner

These can be answered before implementation or during Phase 0/1.

1. Will the app be private forever, or could it become SaaS?
2. Will the worker run on your Mac, home server, or VPS?
3. Do you want all raw Garmin snapshots stored forever or auto-deleted after normalization?
4. Do you want GPS route data stored, or should it be excluded for privacy?
5. Do you want the app to include nutrition/macros later?
6. Do you want Hevy integration for strength workouts?
7. Do you want the AI coach to be strict/tough-love or neutral/clinical?
8. Do you want Bulgarian language support in the UI?
9. Do you want automatic morning notification?
10. Do you want the app to generate full weekly plans or only daily recommendations first?

---

## 37. Source References

Use these references when implementing and verifying integrations.

### Garmin official

- Garmin Developer Program: https://developer.garmin.com/
- Garmin Health API: https://developer.garmin.com/gc-developer-program/health-api/
- Garmin Activity API: https://developer.garmin.com/gc-developer-program/activity-api/
- Garmin Connect Developer Program Overview: https://developerportal.garmin.com/developer-programs/connect-developer-api

### Garmin personal/unofficial

- python-garminconnect GitHub: https://github.com/cyberjunky/python-garminconnect
- python-garminconnect PyPI: https://pypi.org/project/garminconnect/
- GarminDB GitHub: https://github.com/tcgoetz/GarminDB

### AI providers

- OpenAI models: https://developers.openai.com/api/docs/models
- GPT-5.5 model: https://developers.openai.com/api/docs/models/gpt-5.5
- Anthropic Claude models: https://platform.claude.com/docs/en/about-claude/models/overview
- Gemini API models: https://ai.google.dev/gemini-api/docs/models
- Gemini 3 guide: https://ai.google.dev/gemini-api/docs/gemini-3

### Technical stack

- Next.js: https://nextjs.org/docs
- Tailwind CSS: https://tailwindcss.com/docs
- Drizzle ORM: https://orm.drizzle.team/
- Inngest: https://www.inngest.com/docs
- Playwright: https://playwright.dev/
- Vitest: https://vitest.dev/
- Vercel: https://vercel.com/docs
- Neon Postgres: https://neon.tech/docs

---

## 38. Final Architecture Summary

The correct architecture for the current personal version is:

```text
Private Python Garmin Sync Worker
      ↓
Secure Ingest API
      ↓
Raw Snapshot Storage
      ↓
Canonical Postgres Schema
      ↓
Deterministic Analytics
      ↓
Deterministic Recommendation Engine
      ↓
AI Explanation Layer
      ↓
Modern Next.js Dashboard
```

The key rule:

```text
Garmin sync is replaceable.
Analytics are owned by us.
AI explains; it does not blindly decide.
```

This gives the app the best balance of:

- fast MVP
- no Garmin Developer Program blocker
- private data control
- strong testing
- clean architecture
- future official API migration
- high-quality AI coaching
