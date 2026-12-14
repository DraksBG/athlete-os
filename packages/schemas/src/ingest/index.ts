import { z } from "zod";

export const INGEST_SCHEMA_VERSION = 1 as const;

export const GARMIN_SYNC_SOURCES = [
  "python-garminconnect",
  "garmindb",
  "official_garmin",
] as const;

export const GARMIN_SYNC_TYPES = ["today", "date", "range", "backfill"] as const;

export const GARMIN_SYNC_STATUSES = ["pending", "success", "partial", "failed"] as const;

export const GARMIN_DATA_TYPES = [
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
] as const;

export type GarminSyncSource = (typeof GARMIN_SYNC_SOURCES)[number];
export type GarminSyncType = (typeof GARMIN_SYNC_TYPES)[number];
export type GarminSyncStatus = (typeof GARMIN_SYNC_STATUSES)[number];
export type GarminDataType = (typeof GARMIN_DATA_TYPES)[number];

export const garminSyncSourceSchema = z.enum(GARMIN_SYNC_SOURCES);
export const garminSyncTypeSchema = z.enum(GARMIN_SYNC_TYPES);
export const garminSyncStatusSchema = z.enum(GARMIN_SYNC_STATUSES);
export const garminDataTypeSchema = z.enum(GARMIN_DATA_TYPES);

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD");
const isoTimestampSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
    "must be UTC ISO-8601 ending in Z",
  );
const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, "must be 64 lowercase hex chars");

export const ingestSnapshotSchema = z
  .object({
    dataType: garminDataTypeSchema,
    snapshotDate: isoDateSchema,
    externalId: z.string().min(1).nullable(),
    payloadHash: sha256HexSchema,
    rawSizeBytes: z.number().int().nonnegative(),
    payload: z.unknown(),
  })
  .strict();

export const ingestPayloadSchema = z
  .object({
    schemaVersion: z.literal(INGEST_SCHEMA_VERSION),
    source: garminSyncSourceSchema,
    syncType: garminSyncTypeSchema,
    dateFrom: isoDateSchema,
    dateTo: isoDateSchema,
    fetchedAt: isoTimestampSchema,
    snapshots: z.array(ingestSnapshotSchema).min(1),
  })
  .strict()
  .refine((p) => p.dateFrom <= p.dateTo, {
    message: "dateFrom must be ≤ dateTo",
    path: ["dateFrom"],
  });

export const ingestResponseSchema = z
  .object({
    status: z.enum(["accepted", "duplicate"]),
    syncRunId: z.string().uuid(),
    acceptedSnapshots: z.number().int().nonnegative(),
    duplicateSnapshots: z.number().int().nonnegative(),
    rejectedSnapshots: z.number().int().nonnegative(),
    warnings: z.array(z.string()),
  })
  .strict();

export type IngestSnapshot = z.infer<typeof ingestSnapshotSchema>;
export type IngestPayload = z.infer<typeof ingestPayloadSchema>;
export type IngestResponse = z.infer<typeof ingestResponseSchema>;
