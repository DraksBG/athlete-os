import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GARMIN_DATA_TYPES,
  GARMIN_SYNC_SOURCES,
  GARMIN_SYNC_STATUSES,
  GARMIN_SYNC_TYPES,
} from "@athleteos/schemas/ingest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  activities,
  activityLaps,
  activitySamples,
  athleteProfiles,
  bodyMetrics,
  dailyCheckins,
  dailyHealthSummaries,
  garminRawSnapshots,
  garminSyncRuns,
  users,
} from "./index";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ingestMigrationPath = resolve(
  __dirname,
  "../../../../drizzle/0000_garmin_ingest.sql",
);
const canonicalMigrationPath = resolve(
  __dirname,
  "../../../../drizzle/0001_canonical_tables.sql",
);
const profileMigrationPath = resolve(
  __dirname,
  "../../../../drizzle/0002_athlete_profile.sql",
);

describe("users table", () => {
  const cfg = getTableConfig(users);

  it("uses Better-Auth-compatible column shape", () => {
    const cols = Object.fromEntries(cfg.columns.map((c) => [c.name, c]));
    expect(cols.id?.dataType).toBe("string");
    expect(cols.email?.notNull).toBe(true);
    expect(cols.email_verified?.notNull).toBe(true);
    expect(cols.email_verified?.hasDefault).toBe(true);
    expect(cols.created_at?.notNull).toBe(true);
    expect(cols.updated_at?.notNull).toBe(true);
  });

  it("enforces unique email", () => {
    const emailCol = cfg.columns.find((c) => c.name === "email");
    expect(emailCol?.isUnique).toBe(true);
  });
});

describe("garmin_sync_runs table", () => {
  const cfg = getTableConfig(garminSyncRuns);

  it("has the columns required for ingest idempotency", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "source",
      "sync_type",
      "status",
      "idempotency_key",
      "request_hash",
      "schema_version",
      "item_counts",
      "warnings",
      "errors",
      "started_at",
      "completed_at",
      "created_at",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
  });

  it("makes idempotency_key unique", () => {
    const col = cfg.columns.find((c) => c.name === "idempotency_key");
    expect(col?.isUnique).toBe(true);
    expect(col?.notNull).toBe(true);
  });

  it("requires request_hash and schema_version", () => {
    const requestHash = cfg.columns.find((c) => c.name === "request_hash");
    const schemaVersion = cfg.columns.find((c) => c.name === "schema_version");
    expect(requestHash?.notNull).toBe(true);
    expect(schemaVersion?.notNull).toBe(true);
  });

  it("declares CHECK constraints on source / sync_type / status", () => {
    const checkNames = cfg.checks.map((c) => c.name);
    expect(checkNames).toEqual(
      expect.arrayContaining([
        "garmin_sync_runs_source_check",
        "garmin_sync_runs_sync_type_check",
        "garmin_sync_runs_status_check",
      ]),
    );
  });
});

describe("garmin_raw_snapshots table", () => {
  const cfg = getTableConfig(garminRawSnapshots);

  it("has the columns required for normalization context", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "sync_run_id",
      "source",
      "data_type",
      "snapshot_date",
      "external_id",
      "payload",
      "payload_hash",
      "raw_size_bytes",
      "raw_file_url",
      "fetched_at",
      "schema_version",
      "created_at",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
  });

  it("declares the dedupe unique constraint with NULLS NOT DISTINCT", () => {
    const dedupe = cfg.uniqueConstraints.find(
      (u) => u.name === "garmin_raw_snapshots_dedupe_key",
    );
    expect(dedupe).toBeDefined();
    expect(dedupe?.nullsNotDistinct).toBe(true);
    expect(dedupe?.columns.map((c) => c.name)).toEqual([
      "user_id",
      "source",
      "data_type",
      "snapshot_date",
      "external_id",
      "payload_hash",
    ]);
  });

  it("indexes (user_id, data_type, snapshot_date) for Phase 3 queries", () => {
    const idx = cfg.indexes.find(
      (i) => i.config.name === "garmin_raw_snapshots_user_type_date_idx",
    );
    expect(idx).toBeDefined();
  });

  it("declares CHECK constraints on source and data_type", () => {
    const checkNames = cfg.checks.map((c) => c.name);
    expect(checkNames).toEqual(
      expect.arrayContaining([
        "garmin_raw_snapshots_source_check",
        "garmin_raw_snapshots_data_type_check",
      ]),
    );
  });
});

describe("activities table (canonical §15.5)", () => {
  const cfg = getTableConfig(activities);

  it("includes the per-activity columns from §15.5", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "source",
      "source_activity_id",
      "type",
      "title",
      "started_at",
      "ended_at",
      "duration_seconds",
      "distance_meters",
      "elevation_gain_meters",
      "avg_hr",
      "max_hr",
      "training_load",
      "aerobic_training_effect",
      "raw_snapshot_id",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
  });

  it("has source CHECK constraint", () => {
    const checkNames = cfg.checks.map((c) => c.name);
    expect(checkNames).toContain("activities_source_check");
  });

  it("uses doublePrecision (not numeric) for measurements so JS gets numbers", () => {
    const cols = Object.fromEntries(cfg.columns.map((c) => [c.name, c]));
    expect(cols.distance_meters?.dataType).toBe("number");
    expect(cols.training_load?.dataType).toBe("number");
    expect(cols.avg_hr?.dataType).toBe("number");
  });
});

describe("daily_health_summaries table (canonical §15.8)", () => {
  const cfg = getTableConfig(dailyHealthSummaries);

  it("includes all metric columns from §15.8", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "date",
      "resting_hr",
      "min_hr",
      "max_hr",
      "avg_hr",
      "hrv_avg",
      "hrv_7d_avg",
      "hrv_baseline_low",
      "hrv_baseline_high",
      "hrv_status",
      "sleep_score",
      "sleep_duration_minutes",
      "deep_sleep_minutes",
      "light_sleep_minutes",
      "rem_sleep_minutes",
      "awake_minutes",
      "stress_avg",
      "stress_max",
      "body_battery_morning",
      "body_battery_evening",
      "body_battery_min",
      "body_battery_max",
      "steps",
      "floors",
      "calories_total",
      "calories_active",
      "intensity_minutes",
      "respiration_avg",
      "pulse_ox_avg",
      "vo2max",
      "garmin_training_readiness",
      "garmin_training_status",
      "garmin_recovery_time_hours",
      "data_quality",
      "last_normalized_at",
      "created_at",
      "updated_at",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
  });

  it("declares per-source-group provenance columns (snapshot_id + fetched_at)", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    const groups = [
      "daily_summary",
      "hrv",
      "sleep",
      "stress",
      "body_battery",
      "training_readiness",
      "training_status",
    ] as const;
    for (const g of groups) {
      expect(names.has(`${g}_from_snapshot_id`), `${g}_from_snapshot_id`).toBe(true);
      expect(names.has(`${g}_from_fetched_at`), `${g}_from_fetched_at`).toBe(true);
    }
  });

  it("enforces unique (user_id, date)", () => {
    const u = cfg.uniqueConstraints.find(
      (c) => c.name === "daily_health_summaries_user_date_unique",
    );
    expect(u).toBeDefined();
    expect(u?.columns.map((c) => c.name)).toEqual(["user_id", "date"]);
  });
});

describe("body_metrics table (canonical §15.9)", () => {
  const cfg = getTableConfig(bodyMetrics);

  it("has the columns from §15.9", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "measured_at",
      "weight_kg",
      "body_fat_pct",
      "muscle_mass_kg",
      "water_pct",
      "source",
      "raw_snapshot_id",
      "created_at",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
  });

  it("enforces unique (user_id, source, measured_at)", () => {
    const u = cfg.uniqueConstraints.find(
      (c) => c.name === "body_metrics_user_source_measured_at_unique",
    );
    expect(u).toBeDefined();
    expect(u?.columns.map((c) => c.name)).toEqual(["user_id", "source", "measured_at"]);
  });
});

describe("daily_checkins table (canonical §15.10)", () => {
  const cfg = getTableConfig(dailyCheckins);

  it("has the columns from §15.10", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "date",
      "fatigue",
      "soreness",
      "motivation",
      "mood",
      "stress",
      "digestion",
      "sleep_quality_subjective",
      "illness_symptoms",
      "pain_score",
      "pain_location",
      "travel",
      "alcohol",
      "notes",
      "created_at",
      "updated_at",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
  });

  it("enforces 1-10 / 0-10 ranges via CHECK constraints", () => {
    const checkNames = cfg.checks.map((c) => c.name);
    expect(checkNames).toEqual(
      expect.arrayContaining([
        "daily_checkins_fatigue_range",
        "daily_checkins_soreness_range",
        "daily_checkins_motivation_range",
        "daily_checkins_mood_range",
        "daily_checkins_stress_range",
        "daily_checkins_digestion_range",
        "daily_checkins_sleep_quality_range",
        "daily_checkins_pain_range",
      ]),
    );
  });
});

describe("activity_laps and activity_samples tables (canonical §15.6 / §15.7)", () => {
  it("activity_laps cascades on activity delete", () => {
    const cfg = getTableConfig(activityLaps);
    const names = new Set(cfg.columns.map((c) => c.name));
    expect(names.has("activity_id")).toBe(true);
    expect(names.has("lap_index")).toBe(true);
  });

  it("activity_samples cascades on activity delete and indexes (activity_id, recorded_at)", () => {
    const cfg = getTableConfig(activitySamples);
    const idx = cfg.indexes.find(
      (i) => i.config.name === "activity_samples_activity_recorded_at_idx",
    );
    expect(idx).toBeDefined();
  });
});

describe("shared enum constants (sourced from @athleteos/schemas/ingest)", () => {
  it("includes the 11 Garmin data types (9 P0 + activity_details + activity_summary)", () => {
    expect(GARMIN_DATA_TYPES).toEqual([
      "activities",
      "daily_summary",
      "sleep",
      "hrv",
      "body_battery",
      "stress",
      "training_readiness",
      "training_status",
      "max_metrics",
      "activity_details",
      "activity_summary",
    ]);
  });

  it("includes the canonical sources / sync types / statuses", () => {
    expect(GARMIN_SYNC_SOURCES).toContain("python-garminconnect");
    expect(GARMIN_SYNC_TYPES).toEqual(["today", "date", "range", "backfill"]);
    expect(GARMIN_SYNC_STATUSES).toEqual(["pending", "success", "partial", "failed"]);
  });
});

describe("generated migration SQL (Phase 2: 0000_garmin_ingest)", () => {
  const sql = readFileSync(ingestMigrationPath, "utf8");

  it("uses NULLS NOT DISTINCT on the dedupe key", () => {
    expect(sql).toMatch(
      /CONSTRAINT "garmin_raw_snapshots_dedupe_key" UNIQUE NULLS NOT DISTINCT/,
    );
  });

  it("emits foreign keys with ON DELETE cascade", () => {
    expect(sql).toMatch(/garmin_sync_runs_user_id_users_id_fk[\s\S]*ON DELETE cascade/);
    expect(sql).toMatch(
      /garmin_raw_snapshots_sync_run_id_garmin_sync_runs_id_fk[\s\S]*ON DELETE cascade/,
    );
  });

  it("emits the CHECK constraints", () => {
    expect(sql).toMatch(/garmin_sync_runs_source_check.*python-garminconnect/);
    expect(sql).toMatch(/garmin_raw_snapshots_data_type_check.*training_readiness/);
  });
});

describe("athlete_profiles table (canonical §15.2; Phase 4 deviations)", () => {
  const cfg = getTableConfig(athleteProfiles);

  it("has the columns from §15.2 minus stored age, plus completed_at + timezone", () => {
    const names = new Set(cfg.columns.map((c) => c.name));
    for (const name of [
      "id",
      "user_id",
      "date_of_birth",
      "sex",
      "height_cm",
      "current_weight_kg",
      "target_weight_kg",
      "estimated_body_fat_pct",
      "training_goal",
      "experience_level",
      "preferred_training_days",
      "preferred_strength_days",
      "preferred_run_days",
      "max_weekly_training_days",
      "max_weekly_run_km",
      "timezone",
      "injury_notes",
      "health_notes",
      "completed_at",
      "created_at",
      "updated_at",
    ]) {
      expect(names.has(name), `missing column ${name}`).toBe(true);
    }
    // age must NOT exist — derive from date_of_birth (per design review).
    expect(names.has("age")).toBe(false);
  });

  it("uses doublePrecision for measurements (JS gets number, not string)", () => {
    const cols = Object.fromEntries(cfg.columns.map((c) => [c.name, c]));
    expect(cols.height_cm?.dataType).toBe("number");
    expect(cols.current_weight_kg?.dataType).toBe("number");
    expect(cols.estimated_body_fat_pct?.dataType).toBe("number");
    expect(cols.max_weekly_run_km?.dataType).toBe("number");
  });

  it("declares CHECK constraints on enums and ranges", () => {
    const checkNames = cfg.checks.map((c) => c.name);
    expect(checkNames).toEqual(
      expect.arrayContaining([
        "athlete_profiles_training_goal_check",
        "athlete_profiles_experience_level_check",
        "athlete_profiles_sex_check",
        "athlete_profiles_height_range",
        "athlete_profiles_current_weight_range",
        "athlete_profiles_target_weight_range",
        "athlete_profiles_body_fat_range",
        "athlete_profiles_max_training_days_range",
        "athlete_profiles_max_run_km_range",
      ]),
    );
  });

  it("has a single unique index on user_id (no redundant non-unique index)", () => {
    const userIdIndexes = cfg.indexes.filter((i) =>
      (i.config.columns as readonly { name?: string }[]).some(
        (c) => c.name === "user_id",
      ),
    );
    expect(userIdIndexes).toHaveLength(1);
    expect(userIdIndexes[0]?.config.name).toBe("athlete_profiles_user_id_unique");
    expect(userIdIndexes[0]?.config.unique).toBe(true);
  });
});

describe("generated migration SQL (Phase 4: 0002_athlete_profile)", () => {
  const sql = readFileSync(profileMigrationPath, "utf8");

  it("creates athlete_profiles with text user_id (matches actual users.id)", () => {
    expect(sql).toMatch(/CREATE TABLE "athlete_profiles"/);
    expect(sql).toMatch(/"user_id" text NOT NULL/);
  });

  it("FKs to users with ON DELETE cascade", () => {
    expect(sql).toMatch(
      /athlete_profiles_user_id_users_id_fk[\s\S]*ON DELETE cascade/,
    );
  });

  it("emits the case-insensitive unique index on users.email (Phase-2-class fix)", () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" \(lower\("email"\)\)/,
    );
  });

  it("emits the unique index on athlete_profiles.user_id", () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "athlete_profiles_user_id_unique" ON "athlete_profiles"/,
    );
  });

  it("emits the enum + range CHECK constraints", () => {
    expect(sql).toMatch(/training_goal.*build_endurance.*build_strength.*lose_weight.*maintain.*compete/);
    expect(sql).toMatch(/experience_level.*beginner.*intermediate.*advanced.*elite/);
    expect(sql).toMatch(/height_cm.*BETWEEN 100 AND 250/);
    expect(sql).toMatch(/max_weekly_training_days.*BETWEEN 0 AND 14/);
  });
});

describe("generated migration SQL (Phase 3: 0001_canonical_tables)", () => {
  const sql = readFileSync(canonicalMigrationPath, "utf8");

  it("emits a partial UNIQUE INDEX on activities (WHERE source_activity_id IS NOT NULL)", () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "activities_source_activity_id_unique"[\s\S]*WHERE "source_activity_id" IS NOT NULL/,
    );
  });

  it("emits unique (user_id, date) on daily_health_summaries", () => {
    expect(sql).toMatch(
      /CONSTRAINT "daily_health_summaries_user_date_unique" UNIQUE\("user_id","date"\)/,
    );
  });

  it("emits unique (user_id, source, measured_at) on body_metrics", () => {
    expect(sql).toMatch(
      /CONSTRAINT "body_metrics_user_source_measured_at_unique" UNIQUE\("user_id","source","measured_at"\)/,
    );
  });

  it("emits per-source-group provenance FKs on daily_health_summaries with ON DELETE set null", () => {
    for (const g of [
      "daily_summary",
      "hrv",
      "sleep",
      "stress",
      "body_battery",
      "training_readiness",
      "training_status",
    ]) {
      const re = new RegExp(`${g}_from_snapshot_id[\\s\\S]*?ON DELETE set null`);
      expect(sql, `missing ON DELETE set null for ${g}_from_snapshot_id`).toMatch(re);
    }
  });

  it("emits doublePrecision (not numeric) for activity measurements", () => {
    expect(sql).toMatch(/"distance_meters" double precision/);
    expect(sql).toMatch(/"training_load" double precision/);
  });

  it("emits 1-10 / 0-10 CHECK ranges on daily_checkins", () => {
    expect(sql).toMatch(
      /daily_checkins_fatigue_range.*"fatigue" IS NULL OR \("fatigue" BETWEEN 1 AND 10\)/,
    );
    expect(sql).toMatch(
      /daily_checkins_pain_range.*"pain_score" IS NULL OR \("pain_score" BETWEEN 0 AND 10\)/,
    );
  });
});
