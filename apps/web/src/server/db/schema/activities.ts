import { GARMIN_SYNC_SOURCES } from "@athleteos/schemas/ingest";
import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { garminRawSnapshots } from "./garmin-raw-snapshots";
import { users } from "./users";

const sourceList = GARMIN_SYNC_SOURCES.map((s) => `'${s}'`).join(", ");

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    sourceActivityId: text("source_activity_id"),
    type: text("type").notNull(),
    title: text("title"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    timezone: text("timezone"),

    durationSeconds: integer("duration_seconds"),
    movingDurationSeconds: integer("moving_duration_seconds"),
    distanceMeters: doublePrecision("distance_meters"),
    elevationGainMeters: doublePrecision("elevation_gain_meters"),
    elevationLossMeters: doublePrecision("elevation_loss_meters"),

    avgHr: integer("avg_hr"),
    maxHr: integer("max_hr"),

    avgPaceSecPerKm: doublePrecision("avg_pace_sec_per_km"),
    bestPaceSecPerKm: doublePrecision("best_pace_sec_per_km"),

    avgPower: integer("avg_power"),
    maxPower: integer("max_power"),
    avgCadence: doublePrecision("avg_cadence"),
    calories: integer("calories"),

    trainingLoad: doublePrecision("training_load"),
    aerobicTrainingEffect: doublePrecision("aerobic_training_effect"),
    anaerobicTrainingEffect: doublePrecision("anaerobic_training_effect"),
    recoveryTimeHours: doublePrecision("recovery_time_hours"),

    perceivedEffort: integer("perceived_effort"),
    notes: text("notes"),

    rawSnapshotId: uuid("raw_snapshot_id").references(() => garminRawSnapshots.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Partial unique index: prevents duplicate Garmin activities, but allows
    // multiple manual entries (with NULL source_activity_id) per user/source.
    uniqueIndex("activities_source_activity_id_unique")
      .on(table.userId, table.source, table.sourceActivityId)
      .where(sql`"source_activity_id" IS NOT NULL`),
    index("activities_user_started_at_idx").on(table.userId, table.startedAt),
    index("activities_user_type_started_at_idx").on(
      table.userId,
      table.type,
      table.startedAt,
    ),
    check("activities_source_check", sql.raw(`"source" IN (${sourceList})`)),
  ],
);

export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;
