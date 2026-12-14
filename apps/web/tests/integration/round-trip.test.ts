import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

import { garminRawSnapshots, garminSyncRuns } from "@/server/db/schema";
import {
  TEST_OWNER_USER_ID,
  createTestDb,
  isPostgresReachable,
} from "@/server/db/test-helpers";
import { handleIngest } from "@/server/ingest/garmin";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(__dirname, "../fixtures/garmin/2026-05-10/body.json");
const fixtureBody = readFileSync(fixturePath, "utf8");

const INGEST_KEY = "round-trip-test-key";
const env = { ingestKey: INGEST_KEY, ownerUserId: TEST_OWNER_USER_ID };

function makeRequest(idempotencyKey: string, body: string = fixtureBody): Request {
  return new Request("http://test/api/ingest/v1/garmin-personal", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${INGEST_KEY}`,
      "x-athleteos-idempotency-key": idempotencyKey,
    },
    body,
  });
}

const reachable = await isPostgresReachable();

describe.skipIf(!reachable)("Phase 2 round-trip — sanitized 2026-05-10 fixture → ingest", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>["db"];
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const ctx = await createTestDb();
    db = ctx.db;
    cleanup = ctx.cleanup;
  });

  afterAll(async () => {
    await cleanup();
  });

  beforeEach(async () => {
    await db.execute(
      sql`TRUNCATE TABLE "garmin_raw_snapshots", "garmin_sync_runs" RESTART IDENTITY CASCADE`,
    );
  });

  it("ingests the worker-built body exactly as written by build_payload", async () => {
    const fixtureBodyParsed = JSON.parse(fixtureBody) as {
      snapshots: Array<{ dataType: string }>;
    };
    expect(fixtureBodyParsed.snapshots).toHaveLength(9);
    const types = new Set(fixtureBodyParsed.snapshots.map((s) => s.dataType));
    expect(types).toEqual(
      new Set([
        "activities",
        "daily_summary",
        "sleep",
        "hrv",
        "body_battery",
        "stress",
        "training_readiness",
        "training_status",
        "max_metrics",
      ]),
    );

    const res = await handleIngest(
      makeRequest("garmin-personal-2026-05-10-rt000001"),
      { db, env },
    );
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.status).toBe("accepted");
    expect(body.acceptedSnapshots).toBe(9);
    expect(body.duplicateSnapshots).toBe(0);

    const runs = await db.select().from(garminSyncRuns);
    const snaps = await db.select().from(garminRawSnapshots);
    expect(runs).toHaveLength(1);
    expect(snaps).toHaveLength(9);

    const run = runs[0]!;
    expect(run.source).toBe("python-garminconnect");
    expect(run.syncType).toBe("today");
    expect(run.status).toBe("success");
    expect(run.requestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(run.itemCounts).toMatchObject({
      activities: 1,
      daily_summary: 1,
      sleep: 1,
      hrv: 1,
      body_battery: 1,
      stress: 1,
      training_readiness: 1,
      training_status: 1,
      max_metrics: 1,
    });

    const snapTypes = new Set(snaps.map((s) => s.dataType));
    expect(snapTypes.size).toBe(9);
    for (const snap of snaps) {
      expect(snap.payloadHash).toMatch(/^[0-9a-f]{64}$/);
      expect(snap.rawSizeBytes).toBeGreaterThan(0);
      expect(snap.schemaVersion).toBe(1);
      expect(snap.snapshotDate).toBe("2026-05-10");
    }
  });

  it("treats a re-upload of the same fixture body as a duplicate (no new rows)", async () => {
    const key = "garmin-personal-2026-05-10-rt000002";
    const r1 = await handleIngest(makeRequest(key), { db, env });
    const r2 = await handleIngest(makeRequest(key), { db, env });
    const b1 = (await r1.json()) as Record<string, unknown>;
    const b2 = (await r2.json()) as Record<string, unknown>;
    expect(b1.status).toBe("accepted");
    expect(b2.status).toBe("duplicate");

    const runs = await db.select().from(garminSyncRuns);
    const snaps = await db.select().from(garminRawSnapshots);
    expect(runs).toHaveLength(1);
    expect(snaps).toHaveLength(9);
  });

  it("reuploads with a fresh idempotency-key collapse to all duplicates via NULLS NOT DISTINCT", async () => {
    await handleIngest(
      makeRequest("garmin-personal-2026-05-10-rt000003"),
      { db, env },
    );
    const res = await handleIngest(
      makeRequest("garmin-personal-2026-05-10-rt000004"),
      { db, env },
    );
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.status).toBe("accepted");
    expect(body.acceptedSnapshots).toBe(0);
    expect(body.duplicateSnapshots).toBe(9);

    const snaps = await db.select().from(garminRawSnapshots);
    expect(snaps).toHaveLength(9);
  });
});

if (!reachable) {
  describe("Phase 2 round-trip (skipped)", () => {
    it("skipped because local Postgres is unreachable at TEST_DATABASE_URL", () => {
      expect(true).toBe(true);
    });
  });
}
