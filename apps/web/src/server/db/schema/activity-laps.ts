import {
  doublePrecision,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { activities } from "./activities";

// Schema only this phase (no normalizer). Will be populated when the worker
// starts pulling activity_details / activity_splits per APP_PLAN §13.1.
export const activityLaps = pgTable(
  "activity_laps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    lapIndex: integer("lap_index").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    durationSeconds: integer("duration_seconds"),
    distanceMeters: doublePrecision("distance_meters"),
    avgHr: integer("avg_hr"),
    maxHr: integer("max_hr"),
    avgPaceSecPerKm: doublePrecision("avg_pace_sec_per_km"),
    avgPower: integer("avg_power"),
    elevationGainMeters: doublePrecision("elevation_gain_meters"),
  },
  (table) => [
    unique("activity_laps_activity_index_unique").on(table.activityId, table.lapIndex),
    index("activity_laps_activity_id_idx").on(table.activityId),
  ],
);

export type ActivityLap = typeof activityLaps.$inferSelect;
export type NewActivityLap = typeof activityLaps.$inferInsert;
