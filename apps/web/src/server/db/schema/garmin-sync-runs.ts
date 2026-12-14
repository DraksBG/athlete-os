import {
  GARMIN_SYNC_SOURCES,
  GARMIN_SYNC_STATUSES,
  GARMIN_SYNC_TYPES,
} from "@athleteos/schemas/ingest";
import { sql } from "drizzle-orm";
import {
  check,
  date,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

const sourceList = GARMIN_SYNC_SOURCES.map((s) => `'${s}'`).join(", ");
const syncTypeList = GARMIN_SYNC_TYPES.map((s) => `'${s}'`).join(", ");
const statusList = GARMIN_SYNC_STATUSES.map((s) => `'${s}'`).join(", ");

export const garminSyncRuns = pgTable(
  "garmin_sync_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    syncType: text("sync_type").notNull(),
    dateFrom: date("date_from"),
    dateTo: date("date_to"),
    status: text("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    itemCounts: jsonb("item_counts").notNull().default(sql`'{}'::jsonb`),
    warnings: jsonb("warnings").notNull().default(sql`'[]'::jsonb`),
    errors: jsonb("errors").notNull().default(sql`'[]'::jsonb`),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    requestHash: text("request_hash").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (_table) => [
    check(
      "garmin_sync_runs_source_check",
      sql.raw(`"source" IN (${sourceList})`),
    ),
    check(
      "garmin_sync_runs_sync_type_check",
      sql.raw(`"sync_type" IN (${syncTypeList})`),
    ),
    check(
      "garmin_sync_runs_status_check",
      sql.raw(`"status" IN (${statusList})`),
    ),
  ],
);

export type GarminSyncRun = typeof garminSyncRuns.$inferSelect;
export type NewGarminSyncRun = typeof garminSyncRuns.$inferInsert;
