import {
  doublePrecision,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { activities } from "./activities";

// Schema only this phase (no normalizer). Reserved for downsampled GPS / HR /
// power streams from `activity_details` payloads (per APP_PLAN §15.7 + the
// 2026-05-09 GPS ADR: ~5s downsample target).
export const activitySamples = pgTable(
  "activity_samples",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    heartRate: integer("heart_rate"),
    paceSecPerKm: doublePrecision("pace_sec_per_km"),
    power: integer("power"),
    cadence: integer("cadence"),
    altitudeMeters: doublePrecision("altitude_meters"),
    temperatureC: doublePrecision("temperature_c"),
  },
  (table) => [
    index("activity_samples_activity_recorded_at_idx").on(
      table.activityId,
      table.recordedAt,
    ),
  ],
);

export type ActivitySample = typeof activitySamples.$inferSelect;
export type NewActivitySample = typeof activitySamples.$inferInsert;
