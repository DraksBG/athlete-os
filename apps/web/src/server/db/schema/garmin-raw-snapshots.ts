import { GARMIN_DATA_TYPES, GARMIN_SYNC_SOURCES } from "@athleteos/schemas/ingest";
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
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { garminSyncRuns } from "./garmin-sync-runs";
import { users } from "./users";

const sourceList = GARMIN_SYNC_SOURCES.map((s) => `'${s}'`).join(", ");
const dataTypeList = GARMIN_DATA_TYPES.map((s) => `'${s}'`).join(", ");

export const garminRawSnapshots = pgTable(
  "garmin_raw_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    syncRunId: uuid("sync_run_id")
      .notNull()
      .references(() => garminSyncRuns.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    dataType: text("data_type").notNull(),
    snapshotDate: date("snapshot_date").notNull(),
    externalId: text("external_id"),
    payload: jsonb("payload").notNull(),
    payloadHash: text("payload_hash").notNull(),
    rawSizeBytes: integer("raw_size_bytes").notNull(),
    rawFileUrl: text("raw_file_url"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    schemaVersion: integer("schema_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("garmin_raw_snapshots_dedupe_key")
      .on(
        table.userId,
        table.source,
        table.dataType,
        table.snapshotDate,
        table.externalId,
        table.payloadHash,
      )
      .nullsNotDistinct(),
    index("garmin_raw_snapshots_user_type_date_idx").on(
      table.userId,
      table.dataType,
      table.snapshotDate,
    ),
    check(
      "garmin_raw_snapshots_source_check",
      sql.raw(`"source" IN (${sourceList})`),
    ),
    check(
      "garmin_raw_snapshots_data_type_check",
      sql.raw(`"data_type" IN (${dataTypeList})`),
    ),
  ],
);

export type GarminRawSnapshot = typeof garminRawSnapshots.$inferSelect;
export type NewGarminRawSnapshot = typeof garminRawSnapshots.$inferInsert;
