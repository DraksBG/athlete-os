import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  activities,
  dailyHealthSummaries,
  garminRawSnapshots,
  garminSyncRuns,
} from "../db/schema";
import {
  TEST_OWNER_USER_ID,
  createTestDb,
  isPostgresReachable,
} from "../db/test-helpers";
import { normalizeSnapshots, normalizeUserDate } from "./orchestrator";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(
  __dirname,
  "../../../tests/fixtures/garmin/2026-05-10",
);

function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(fixtureDir, name), "utf8"));
}

const FIXTURES: { name: string; dataType: string; externalId: string | null }[] = [
  { name: "daily-summary.json", dataType: "daily_summary", externalId: null },
  { name: "hrv.json", dataType: "hrv", externalId: null },
  { name: "sleep.json", dataType: "sleep", externalId: null },
  { name: "stress.json", dataType: "stress", externalId: null },
  { name: "body-battery.json", dataType: "body_battery", externalId: null },
  { name: "training-readiness.json", dataType: "training_readiness", externalId: null },
  { name: "training-status.json", dataType: "training_status", externalId: null },
  { name: "max-metrics.json", dataType: "max_metrics", externalId: null },
  { name: "activities.json", dataType: "activities", externalId: null },
];

const SNAPSHOT_DATE = "2026-05-10";
const FETCHED_AT = new Date("2026-05-10T12:12:29.515Z");

async function seedSyncRunAndSnapshots(env: TestEnv) {
  const [run] = await env.db
    .insert(garminSyncRuns)
    .values({
      userId: TEST_OWNER_USER_ID,
      source: "python-garminconnect",
      syncType: "today",
      dateFrom: SNAPSHOT_DATE,
      dateTo: SNAPSHOT_DATE,
      status: "success",
      idempotencyKey: `test-${Date.now()}-${Math.random()}`,
      requestHash: "0".repeat(64),
      schemaVersion: 1,
      itemCounts: {},
    })
    .returning({ id: garminSyncRuns.id });

  const inserted = await env.db
    .insert(garminRawSnapshots)
    .values(
      FIXTURES.map((f) => {
        const payload = readFixture(f.name);
        return {
          userId: TEST_OWNER_USER_ID,
          syncRunId: run!.id,
          source: "python-garminconnect",
          dataType: f.dataType,
          snapshotDate: SNAPSHOT_DATE,
          externalId: f.externalId,
          payload,
          payloadHash: "deadbeef".repeat(8),
          rawSizeBytes: JSON.stringify(payload).length,
          fetchedAt: FETCHED_AT,
          schemaVersion: 1,
        };
      }),
    )
    .returning({ id: garminRawSnapshots.id, dataType: garminRawSnapshots.dataType });
  return inserted;
}

const reachable = await isPostgresReachable();

describe.skipIf(!reachable)("normalizeSnapshots — full 2026-05-10 fixture set", () => {
  let env: TestEnv;
  let snapshotIds: string[];

  beforeAll(async () => {
    env = await createTestDb();
    const inserted = await seedSyncRunAndSnapshots(env);
    snapshotIds = inserted.map((r) => r.id);
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("produces one daily_health_summaries row merging all 7 contributing groups", async () => {
    const outcomes = await normalizeSnapshots(env.db, snapshotIds);

    // 9 snapshots: 7 daily-health groups + activities (noop, empty list) +
    // max_metrics (no normalizer → skipped). 7 ok + 2 skipped, 0 errors.
    const ok = outcomes.filter((o) => o.status === "ok");
    const skipped = outcomes.filter((o) => o.status === "skipped");
    const errors = outcomes.filter((o) => o.status === "error");
    expect(errors).toEqual([]);
    expect(ok).toHaveLength(7);
    expect(skipped).toHaveLength(2);

    const rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(
        and(
          eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID),
          eq(dailyHealthSummaries.date, SNAPSHOT_DATE),
        ),
      );
    expect(rows).toHaveLength(1);
    const r = rows[0]!;

    // From daily_summary
    expect(r.steps).toBe(10823);
    expect(r.caloriesActive).toBe(390);
    expect(r.intensityMinutes).toBe(11);
    expect(r.restingHr).toBe(52);
    expect(r.dailySummaryFromSnapshotId).toBeTypeOf("string");

    // From hrv
    expect(r.hrvAvg).toBe(35);
    expect(r.hrvStatus).toBe("BALANCED");
    expect(r.hrvFromSnapshotId).toBeTypeOf("string");

    // From sleep
    expect(r.sleepScore).toBe(21);
    expect(r.sleepDurationMinutes).toBe(80);

    // From stress
    expect(r.stressAvg).toBe(43);
    expect(r.stressMax).toBe(99);

    // From body_battery
    expect(r.bodyBatteryMin).toBe(6);
    expect(r.bodyBatteryMax).toBe(34);

    // From training_readiness
    expect(r.garminTrainingReadiness).toBe(15);

    // From training_status
    expect(r.vo2max).toBe(43.34);

    // last_normalized_at populated
    expect(r.lastNormalizedAt).toBeInstanceOf(Date);
  });

  it("creates zero activities rows for the empty-list fixture day", async () => {
    const rows = await env.db.select().from(activities);
    expect(rows).toHaveLength(0);
  });

  it("re-running the orchestrator with the same snapshots is idempotent", async () => {
    const beforeRows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    const beforeRow = beforeRows[0]!;

    const outcomes = await normalizeSnapshots(env.db, snapshotIds);
    const errors = outcomes.filter((o) => o.status === "error");
    expect(errors).toEqual([]);

    const afterRows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(afterRows).toHaveLength(1);
    const afterRow = afterRows[0]!;

    // Values are unchanged
    expect(afterRow.steps).toBe(beforeRow.steps);
    expect(afterRow.hrvAvg).toBe(beforeRow.hrvAvg);
    expect(afterRow.sleepScore).toBe(beforeRow.sleepScore);
    expect(afterRow.stressAvg).toBe(beforeRow.stressAvg);
    expect(afterRow.vo2max).toBe(beforeRow.vo2max);
    expect(afterRow.id).toBe(beforeRow.id);

    // Provenance pointers unchanged (same snapshot ids)
    expect(afterRow.dailySummaryFromSnapshotId).toBe(
      beforeRow.dailySummaryFromSnapshotId,
    );
  });

  it("normalizeUserDate(user, date) finds and processes all snapshots for that date", async () => {
    const outcomes = await normalizeUserDate(
      env.db,
      TEST_OWNER_USER_ID,
      SNAPSHOT_DATE,
    );
    expect(outcomes.length).toBe(snapshotIds.length);
  });
});

describe.skipIf(!reachable)("normalizeSnapshots — synthetic activities ingest", () => {
  let env: TestEnv;
  let snapshotId: string;

  beforeAll(async () => {
    env = await createTestDb();
    const [run] = await env.db
      .insert(garminSyncRuns)
      .values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        syncType: "today",
        dateFrom: SNAPSHOT_DATE,
        dateTo: SNAPSHOT_DATE,
        status: "success",
        idempotencyKey: `act-${Date.now()}-${Math.random()}`,
        requestHash: "0".repeat(64),
        schemaVersion: 1,
        itemCounts: {},
      })
      .returning({ id: garminSyncRuns.id });

    const payload = {
      ActivitiesForDay: {
        payload: [
          {
            activityId: 12345,
            activityName: "Morning Run",
            activityType: { typeKey: "running" },
            startTimeGMT: "2026-05-10 06:30:00",
            duration: 1800,
            distance: 5000,
            averageHR: 145,
            maxHR: 168,
            averageSpeed: 2.78,
            calories: 350,
            activityTrainingLoad: 80.5,
            aerobicTrainingEffect: 3.2,
          },
        ],
      },
    };
    const [snap] = await env.db
      .insert(garminRawSnapshots)
      .values({
        userId: TEST_OWNER_USER_ID,
        syncRunId: run!.id,
        source: "python-garminconnect",
        dataType: "activities",
        snapshotDate: SNAPSHOT_DATE,
        externalId: null,
        payload,
        payloadHash: "deadbeef".repeat(8),
        rawSizeBytes: JSON.stringify(payload).length,
        fetchedAt: FETCHED_AT,
        schemaVersion: 1,
      })
      .returning({ id: garminRawSnapshots.id });
    snapshotId = snap!.id;
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("upserts the activity, idempotent on replay", async () => {
    const first = await normalizeSnapshots(env.db, [snapshotId]);
    expect(first[0]?.status).toBe("ok");
    expect(first[0]?.outputs).toBe(1);
    expect(first[0]?.applied).toBe(1);

    const rows1 = await env.db.select().from(activities);
    expect(rows1).toHaveLength(1);
    expect(rows1[0]?.sourceActivityId).toBe("12345");
    expect(rows1[0]?.title).toBe("Morning Run");
    expect(rows1[0]?.distanceMeters).toBe(5000);

    // Re-run; partial unique on (user, source, source_activity_id) should
    // upsert (overwrite) rather than insert a second row.
    const second = await normalizeSnapshots(env.db, [snapshotId]);
    expect(second[0]?.status).toBe("ok");
    const rows2 = await env.db.select().from(activities);
    expect(rows2).toHaveLength(1);
    expect(rows2[0]?.id).toBe(rows1[0]?.id);
  });
});
