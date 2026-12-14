import { GARMIN_SYNC_SOURCES } from "@athleteos/schemas/ingest";
import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { garminRawSnapshots } from "./garmin-raw-snapshots";
import { users } from "./users";

const sourceList = GARMIN_SYNC_SOURCES.map((s) => `'${s}'`).join(", ");

export const bodyMetrics = pgTable(
  "body_metrics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    weightKg: doublePrecision("weight_kg"),
    bodyFatPct: doublePrecision("body_fat_pct"),
    muscleMassKg: doublePrecision("muscle_mass_kg"),
    waterPct: doublePrecision("water_pct"),
    source: text("source").notNull(),
    rawSnapshotId: uuid("raw_snapshot_id").references(() => garminRawSnapshots.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("body_metrics_user_source_measured_at_unique").on(
      table.userId,
      table.source,
      table.measuredAt,
    ),
    index("body_metrics_user_measured_at_idx").on(table.userId, table.measuredAt),
    check("body_metrics_source_check", sql.raw(`"source" IN (${sourceList})`)),
  ],
);

export type BodyMetric = typeof bodyMetrics.$inferSelect;
export type NewBodyMetric = typeof bodyMetrics.$inferInsert;
