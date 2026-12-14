import { sql } from "drizzle-orm";
import {
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { garminRawSnapshots } from "./garmin-raw-snapshots";
import { users } from "./users";

export const dailyHealthSummaries = pgTable(
  "daily_health_summaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),

    restingHr: integer("resting_hr"),
    minHr: integer("min_hr"),
    maxHr: integer("max_hr"),
    avgHr: integer("avg_hr"),

    hrvAvg: doublePrecision("hrv_avg"),
    hrv7dAvg: doublePrecision("hrv_7d_avg"),
    hrvBaselineLow: doublePrecision("hrv_baseline_low"),
    hrvBaselineHigh: doublePrecision("hrv_baseline_high"),
    hrvStatus: text("hrv_status"),

    sleepScore: integer("sleep_score"),
    sleepDurationMinutes: integer("sleep_duration_minutes"),
    deepSleepMinutes: integer("deep_sleep_minutes"),
    lightSleepMinutes: integer("light_sleep_minutes"),
    remSleepMinutes: integer("rem_sleep_minutes"),
    awakeMinutes: integer("awake_minutes"),

    stressAvg: doublePrecision("stress_avg"),
    stressMax: doublePrecision("stress_max"),

    bodyBatteryMorning: integer("body_battery_morning"),
    bodyBatteryEvening: integer("body_battery_evening"),
    bodyBatteryMin: integer("body_battery_min"),
    bodyBatteryMax: integer("body_battery_max"),

    steps: integer("steps"),
    floors: doublePrecision("floors"),
    caloriesTotal: integer("calories_total"),
    caloriesActive: integer("calories_active"),
    intensityMinutes: integer("intensity_minutes"),

    respirationAvg: doublePrecision("respiration_avg"),
    pulseOxAvg: doublePrecision("pulse_ox_avg"),
    vo2max: doublePrecision("vo2max"),

    garminTrainingReadiness: integer("garmin_training_readiness"),
    garminTrainingStatus: text("garmin_training_status"),
    garminRecoveryTimeHours: doublePrecision("garmin_recovery_time_hours"),

    // Per-source-group provenance: the snapshot whose data currently
    // populates the columns owned by that group, plus the snapshot's
    // fetched_at. The fetched_at is the freshness gate: an older snapshot
    // must NOT overwrite newer normalized data for the same group.
    dailySummaryFromSnapshotId: uuid("daily_summary_from_snapshot_id").references(
      () => garminRawSnapshots.id,
      { onDelete: "set null" },
    ),
    dailySummaryFromFetchedAt: timestamp("daily_summary_from_fetched_at", {
      withTimezone: true,
    }),

    hrvFromSnapshotId: uuid("hrv_from_snapshot_id").references(
      () => garminRawSnapshots.id,
      { onDelete: "set null" },
    ),
    hrvFromFetchedAt: timestamp("hrv_from_fetched_at", { withTimezone: true }),

    sleepFromSnapshotId: uuid("sleep_from_snapshot_id").references(
      () => garminRawSnapshots.id,
      { onDelete: "set null" },
    ),
    sleepFromFetchedAt: timestamp("sleep_from_fetched_at", { withTimezone: true }),

    stressFromSnapshotId: uuid("stress_from_snapshot_id").references(
      () => garminRawSnapshots.id,
      { onDelete: "set null" },
    ),
    stressFromFetchedAt: timestamp("stress_from_fetched_at", { withTimezone: true }),

    bodyBatteryFromSnapshotId: uuid("body_battery_from_snapshot_id").references(
      () => garminRawSnapshots.id,
      { onDelete: "set null" },
    ),
    bodyBatteryFromFetchedAt: timestamp("body_battery_from_fetched_at", {
      withTimezone: true,
    }),

    trainingReadinessFromSnapshotId: uuid(
      "training_readiness_from_snapshot_id",
    ).references(() => garminRawSnapshots.id, { onDelete: "set null" }),
    trainingReadinessFromFetchedAt: timestamp("training_readiness_from_fetched_at", {
      withTimezone: true,
    }),

    trainingStatusFromSnapshotId: uuid("training_status_from_snapshot_id").references(
      () => garminRawSnapshots.id,
      { onDelete: "set null" },
    ),
    trainingStatusFromFetchedAt: timestamp("training_status_from_fetched_at", {
      withTimezone: true,
    }),

    dataQuality: jsonb("data_quality").notNull().default(sql`'{}'::jsonb`),
    lastNormalizedAt: timestamp("last_normalized_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("daily_health_summaries_user_date_unique").on(table.userId, table.date),
    index("daily_health_summaries_user_date_idx").on(table.userId, table.date),
  ],
);

export type DailyHealthSummary = typeof dailyHealthSummaries.$inferSelect;
export type NewDailyHealthSummary = typeof dailyHealthSummaries.$inferInsert;
