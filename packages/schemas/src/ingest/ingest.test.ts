import { describe, expect, it } from "vitest";

import {
  GARMIN_DATA_TYPES,
  GARMIN_SYNC_SOURCES,
  GARMIN_SYNC_STATUSES,
  GARMIN_SYNC_TYPES,
  INGEST_SCHEMA_VERSION,
  ingestPayloadSchema,
  ingestResponseSchema,
  ingestSnapshotSchema,
} from "./index.js";

const validSha = "a".repeat(64);
const validSnapshot = {
  dataType: "daily_summary",
  snapshotDate: "2026-05-10",
  externalId: null,
  payloadHash: validSha,
  rawSizeBytes: 1234,
  payload: { foo: "bar" },
};
const validPayload = {
  schemaVersion: 1,
  source: "python-garminconnect",
  syncType: "today",
  dateFrom: "2026-05-10",
  dateTo: "2026-05-10",
  fetchedAt: "2026-05-10T12:12:29.515629Z",
  snapshots: [validSnapshot],
};

describe("INGEST_SCHEMA_VERSION", () => {
  it("is the canonical version 1", () => {
    expect(INGEST_SCHEMA_VERSION).toBe(1);
  });
});

describe("frozen enum constants", () => {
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

  it("includes the canonical sources, sync types, and statuses", () => {
    expect(GARMIN_SYNC_SOURCES).toEqual(["python-garminconnect", "garmindb", "official_garmin"]);
    expect(GARMIN_SYNC_TYPES).toEqual(["today", "date", "range", "backfill"]);
    expect(GARMIN_SYNC_STATUSES).toEqual(["pending", "success", "partial", "failed"]);
  });
});

describe("ingestSnapshotSchema", () => {
  it("accepts a well-formed snapshot", () => {
    expect(ingestSnapshotSchema.parse(validSnapshot)).toEqual(validSnapshot);
  });

  it("accepts string externalId for activity_details", () => {
    const detail = {
      ...validSnapshot,
      dataType: "activity_details",
      externalId: "12345",
    };
    expect(() => ingestSnapshotSchema.parse(detail)).not.toThrow();
  });

  it("rejects unknown dataType", () => {
    expect(() =>
      ingestSnapshotSchema.parse({ ...validSnapshot, dataType: "weight" }),
    ).toThrow();
  });

  it("rejects empty-string externalId (must be null or non-empty)", () => {
    expect(() => ingestSnapshotSchema.parse({ ...validSnapshot, externalId: "" })).toThrow();
  });

  it("rejects payloadHash that is not 64 lowercase hex chars", () => {
    expect(() =>
      ingestSnapshotSchema.parse({ ...validSnapshot, payloadHash: "ABC" }),
    ).toThrow();
    expect(() =>
      ingestSnapshotSchema.parse({ ...validSnapshot, payloadHash: "A".repeat(64) }),
    ).toThrow();
  });

  it("rejects negative rawSizeBytes", () => {
    expect(() => ingestSnapshotSchema.parse({ ...validSnapshot, rawSizeBytes: -1 })).toThrow();
  });

  it("rejects extra unknown keys (strict mode)", () => {
    expect(() =>
      ingestSnapshotSchema.parse({ ...validSnapshot, extra: "nope" }),
    ).toThrow();
  });
});

describe("ingestPayloadSchema", () => {
  it("accepts a well-formed payload", () => {
    expect(() => ingestPayloadSchema.parse(validPayload)).not.toThrow();
  });

  it("rejects schemaVersion ≠ 1", () => {
    expect(() => ingestPayloadSchema.parse({ ...validPayload, schemaVersion: 2 })).toThrow();
  });

  it("rejects empty snapshots array", () => {
    expect(() => ingestPayloadSchema.parse({ ...validPayload, snapshots: [] })).toThrow();
  });

  it("rejects non-UTC fetchedAt (no Z suffix)", () => {
    expect(() =>
      ingestPayloadSchema.parse({ ...validPayload, fetchedAt: "2026-05-10T12:12:29+00:00" }),
    ).toThrow();
  });

  it("rejects dateFrom > dateTo", () => {
    expect(() =>
      ingestPayloadSchema.parse({
        ...validPayload,
        dateFrom: "2026-05-11",
        dateTo: "2026-05-10",
      }),
    ).toThrow();
  });

  it("rejects bad bearer-equivalent payload (missing source)", () => {
    const { source: _source, ...rest } = validPayload;
    expect(() => ingestPayloadSchema.parse(rest)).toThrow();
  });
});

describe("ingestResponseSchema", () => {
  it("accepts an accepted response", () => {
    const ok = {
      status: "accepted",
      syncRunId: "123e4567-e89b-12d3-a456-426614174000",
      acceptedSnapshots: 9,
      duplicateSnapshots: 0,
      rejectedSnapshots: 0,
      warnings: [],
    };
    expect(() => ingestResponseSchema.parse(ok)).not.toThrow();
  });

  it("rejects non-uuid syncRunId", () => {
    expect(() =>
      ingestResponseSchema.parse({
        status: "accepted",
        syncRunId: "not-a-uuid",
        acceptedSnapshots: 0,
        duplicateSnapshots: 0,
        rejectedSnapshots: 0,
        warnings: [],
      }),
    ).toThrow();
  });
});
