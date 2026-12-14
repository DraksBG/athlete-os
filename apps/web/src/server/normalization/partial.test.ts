import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dailyHealthSummaries, garminRawSnapshots, garminSyncRuns } from "../db/schema";
import { TEST_OWNER_USER_ID, createTestDb, isPostgresReachable } from "../db/test-helpers";
import { normalizeSnapshots } from "./orchestrator";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const SNAPSHOT_DATE = "2026-05-10";
const FETCHED_AT = new Date("2026-05-10T12:00:00.000Z");

async function seedRun(env: TestEnv, key: string): Promise<string> {
  const [run] = await env.db
    .insert(garminSyncRuns)
    .values({
      userId: TEST_OWNER_USER_ID,
      source: "python-garminconnect",
      syncType: "today",
      dateFrom: SNAPSHOT_DATE,
      dateTo: SNAPSHOT_DATE,
      status: "success",
      idempotencyKey: key,
      requestHash: "0".repeat(64),
      schemaVersion: 1,
      itemCounts: {},
    })
    .returning({ id: garminSyncRuns.id });
  return run!.id;
}

async function seedSnapshot(
  env: TestEnv,
  runId: string,
  dataType: string,
  payload: unknown,
  fetchedAt = FETCHED_AT,
  payloadHashSuffix = "",
): Promise<string> {
  const [s] = await env.db
    .insert(garminRawSnapshots)
    .values({
      userId: TEST_OWNER_USER_ID,
      syncRunId: runId,
      source: "python-garminconnect",
      dataType,
      snapshotDate: SNAPSHOT_DATE,
      externalId: null,
      payload: payload as object,
      payloadHash: ("a".repeat(60) + payloadHashSuffix.padStart(4, "0")).slice(0, 64),
      rawSizeBytes: JSON.stringify(payload).length,
      fetchedAt,
      schemaVersion: 1,
    })
    .returning({ id: garminRawSnapshots.id });
  return s!.id;
}

const reachable = await isPostgresReachable();

describe.skipIf(!reachable)("normalizeSnapshots — partial / broken payloads", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("hrv with no hrvSummary → skipped, no row written", async () => {
    const runId = await seedRun(env, "partial-hrv-no-summary");
    const id = await seedSnapshot(env, runId, "hrv", {
      somethingElse: 1,
    }, FETCHED_AT, "1");
    const out = await normalizeSnapshots(env.db, [id]);
    expect(out[0]?.status).toBe("skipped");

    const rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows).toHaveLength(0);
  });

  it("sleep with no dailySleepDTO → skipped, no row written", async () => {
    const runId = await seedRun(env, "partial-sleep-no-dto");
    const id = await seedSnapshot(env, runId, "sleep", {
      restingHeartRate: 50,
    }, FETCHED_AT, "2");
    const out = await normalizeSnapshots(env.db, [id]);
    expect(out[0]?.status).toBe("skipped");
    const rows = await env.db.select().from(dailyHealthSummaries);
    expect(rows).toHaveLength(0);
  });

  it("daily_summary with most fields missing → row written with NULLs", async () => {
    const runId = await seedRun(env, "partial-daily-summary");
    const id = await seedSnapshot(
      env,
      runId,
      "daily_summary",
      { calendarDate: SNAPSHOT_DATE, totalSteps: 5000 },
      FETCHED_AT,
      "3",
    );
    const out = await normalizeSnapshots(env.db, [id]);
    expect(out[0]?.status).toBe("ok");
    expect(out[0]?.applied).toBe(1);
    const rows = await env.db.select().from(dailyHealthSummaries);
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r.steps).toBe(5000);
    expect(r.intensityMinutes).toBeNull();
    expect(r.restingHr).toBeNull();
    expect(r.caloriesActive).toBeNull();
    expect(r.dailySummaryFromSnapshotId).toBe(id);
  });

  it("garbage payload (string) → noop, no exception", async () => {
    const runId = await seedRun(env, "partial-garbage");
    const id = await seedSnapshot(env, runId, "stress", "not-an-object", FETCHED_AT, "4");
    const out = await normalizeSnapshots(env.db, [id]);
    expect(out[0]?.status).toBe("skipped");
    expect(out[0]?.reason).toContain("not an object");
  });
});
