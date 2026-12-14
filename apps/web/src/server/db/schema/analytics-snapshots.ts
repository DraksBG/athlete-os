import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Phase 6.0 — Analytics snapshots table per APP_PLAN.md §15.11.
//
// Storage shape: one row per `(user_id, date, window_days)`. Per pre-Phase-6
// design review item #1: keep the spec'd shape (vs a wide single-row-per-
// day jsonb) so each window's recompute is independent and idempotent.
//
// Per design review SHOULD-FIX: `metrics` and `data_quality` jsonb both carry an
// explicit `version` field so future schema migrations don't break old rows.
export const analyticsSnapshots = pgTable(
  "analytics_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    windowDays: integer("window_days").notNull(),
    metrics: jsonb("metrics").notNull(),
    dataQuality: jsonb("data_quality").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("analytics_snapshots_user_date_window_unique").on(
      table.userId,
      table.date,
      table.windowDays,
    ),
    index("analytics_snapshots_user_date_idx").on(table.userId, table.date),
    check(
      "analytics_snapshots_window_days_check",
      sql`"window_days" IN (1, 3, 7, 14, 28, 90)`,
    ),
  ],
);

export type AnalyticsSnapshot = typeof analyticsSnapshots.$inferSelect;
export type NewAnalyticsSnapshot = typeof analyticsSnapshots.$inferInsert;
