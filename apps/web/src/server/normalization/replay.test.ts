import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dailyHealthSummaries, garminRawSnapshots, garminSyncRuns } from "../db/schema";
import { TEST_OWNER_USER_ID, createTestDb, isPostgresReachable } from "../db/test-helpers";
import { normalizeSnapshots } from "./orchestrator";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const SNAPSHOT_DATE = "2026-05-10";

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
  fetchedAt: Date,
  payloadHashSuffix: string,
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
      payloadHash: ("b".repeat(60) + payloadHashSuffix.padStart(4, "0")).slice(0, 64),
      rawSizeBytes: JSON.stringify(payload).length,
      fetchedAt,
      schemaVersion: 1,
    })
    .returning({ id: garminRawSnapshots.id });
  return s!.id;
}

const reachable = await isPostgresReachable();

describe.skipIf(!reachable)("freshness gate — out-of-order snapshots", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("older snapshot must NOT overwrite values from a newer one (per group)", async () => {
    const runOld = await seedRun(env, "ooo-old");
    const runNew = await seedRun(env, "ooo-new");

    // Newer hrv snapshot (T2) is normalized first, sets hrv_avg=50.
    const newer = await seedSnapshot(
      env,
      runNew,
      "hrv",
      { hrvSummary: { lastNightAvg: 50, status: "BALANCED" } },
      new Date("2026-05-10T20:00:00.000Z"),
      "n",
    );
    await normalizeSnapshots(env.db, [newer]);

    let rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows[0]?.hrvAvg).toBe(50);
    expect(rows[0]?.hrvFromSnapshotId).toBe(newer);

    // Now an OLDER hrv snapshot (T1, before T2) shows up. Out-of-order
    // backfill or replay scenario. Must NOT overwrite hrv_avg.
    const older = await seedSnapshot(
      env,
      runOld,
      "hrv",
      { hrvSummary: { lastNightAvg: 99, status: "UNBALANCED" } },
      new Date("2026-05-10T08:00:00.000Z"),
      "o",
    );
    const out = await normalizeSnapshots(env.db, [older]);
    expect(out[0]?.status).toBe("ok");
    // outputs=1 (one upsert attempted), applied=0 (the WHERE on the
    // conflict UPDATE filtered it out).
    expect(out[0]?.outputs).toBe(1);
    expect(out[0]?.applied).toBe(0);

    rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    // Newer values stand: hrv_avg still 50, provenance still points at the
    // newer snapshot.
    expect(rows[0]?.hrvAvg).toBe(50);
    expect(rows[0]?.hrvStatus).toBe("BALANCED");
    expect(rows[0]?.hrvFromSnapshotId).toBe(newer);
  });
});

describe.skipIf(!reachable)("bug-fix replay — corrected normalizer overwrites stale values", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("re-normalizing a NEWER snapshot for the same group fully overwrites prior values", async () => {
    const runOriginal = await seedRun(env, "fix-original");
    const original = await seedSnapshot(
      env,
      runOriginal,
      "stress",
      { avgStressLevel: 30, maxStressLevel: 60 },
      new Date("2026-05-10T08:00:00.000Z"),
      "1",
    );
    await normalizeSnapshots(env.db, [original]);
    let rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows[0]?.stressAvg).toBe(30);

    // Now a corrected/refetched stress snapshot lands later (e.g., we
    // re-fetched after Garmin's late aggregation revised the values).
    const runCorrected = await seedRun(env, "fix-corrected");
    const corrected = await seedSnapshot(
      env,
      runCorrected,
      "stress",
      { avgStressLevel: 41, maxStressLevel: 88 },
      new Date("2026-05-10T22:00:00.000Z"),
      "2",
    );
    const out = await normalizeSnapshots(env.db, [corrected]);
    expect(out[0]?.status).toBe("ok");
    expect(out[0]?.applied).toBe(1);

    rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows[0]?.stressAvg).toBe(41);
    expect(rows[0]?.stressMax).toBe(88);
    expect(rows[0]?.stressFromSnapshotId).toBe(corrected);
  });

  it("identical snapshot replayed → applied=true, but no observable change", async () => {
    const runId = await seedRun(env, "replay-identical");
    const snapshotId = await seedSnapshot(
      env,
      runId,
      "training_readiness",
      { score: 70 },
      new Date("2026-05-10T08:00:00.000Z"),
      "3",
    );
    const first = await normalizeSnapshots(env.db, [snapshotId]);
    expect(first[0]?.applied).toBe(1);

    const second = await normalizeSnapshots(env.db, [snapshotId]);
    // The freshness gate uses >= so identical fetched_at re-applies (writes
    // the same values + bumps updated_at). Still 1 row.
    expect(second[0]?.applied).toBe(1);

    const rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.garminTrainingReadiness).toBe(70);
  });
});

describe.skipIf(!reachable)("freshness gate — equal fetched_at, distinct snapshots", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("two distinct snapshots with the same fetched_at do NOT race-overwrite each other", async () => {
    // Run-level fetched_at is shared across a worker upload, so multiple
    // distinct snapshots for the same group can carry identical
    // fetched_at values. The freshness gate must not let a SECOND distinct
    // snapshot mutate the first's columns just because timestamps tie.
    const sharedFetchedAt = new Date("2026-05-10T10:00:00.000Z");
    const runA = await seedRun(env, "eq-A");
    const runB = await seedRun(env, "eq-B");
    const first = await seedSnapshot(
      env,
      runA,
      "stress",
      { avgStressLevel: 30, maxStressLevel: 60 },
      sharedFetchedAt,
      "1",
    );
    const out1 = await normalizeSnapshots(env.db, [first]);
    expect(out1[0]?.applied).toBe(1);

    const second = await seedSnapshot(
      env,
      runB,
      "stress",
      { avgStressLevel: 99, maxStressLevel: 99 },
      sharedFetchedAt, // same timestamp, different snapshot id
      "2",
    );
    const out2 = await normalizeSnapshots(env.db, [second]);
    expect(out2[0]?.status).toBe("ok");
    // outputs=1 (one upsert attempted), applied=0 (the freshness gate
    // refused the overwrite because the existing snapshot id differs).
    expect(out2[0]?.outputs).toBe(1);
    expect(out2[0]?.applied).toBe(0);

    const rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows[0]?.stressAvg).toBe(30); // first snapshot's value stands
    expect(rows[0]?.stressFromSnapshotId).toBe(first);
  });

  it("idempotent replay of the SAME snapshot at the same fetched_at still applies", async () => {
    // separate test env state so the previous test's row doesn't interfere
    const runId = await seedRun(env, "eq-replay-same");
    const snapshotId = await seedSnapshot(
      env,
      runId,
      "training_readiness",
      { score: 55 },
      new Date("2026-05-10T11:00:00.000Z"),
      "3",
    );
    const first = await normalizeSnapshots(env.db, [snapshotId]);
    expect(first[0]?.applied).toBe(1);
    const second = await normalizeSnapshots(env.db, [snapshotId]);
    // Same snapshot id + same fetched_at → freshness gate allows it
    // (the IS NOT DISTINCT FROM clause matches).
    expect(second[0]?.applied).toBe(1);
  });
});

describe.skipIf(!reachable)("orchestrator processes snapshots in deterministic order", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("when caller passes ids in any order, older fetched_at is applied first; newer wins", async () => {
    const runId = await seedRun(env, "ord-run");
    // Seed older first (so it has lower id), then newer.
    const olderId = await seedSnapshot(
      env,
      runId,
      "hrv",
      { hrvSummary: { lastNightAvg: 99, status: "STALE" } },
      new Date("2026-05-10T06:00:00.000Z"),
      "1",
    );
    const newerId = await seedSnapshot(
      env,
      runId,
      "hrv",
      { hrvSummary: { lastNightAvg: 50, status: "FRESH" } },
      new Date("2026-05-10T20:00:00.000Z"),
      "2",
    );
    // Caller passes them in REVERSE order (newer first). Orchestrator must
    // sort by fetched_at ASC so the newer snapshot is processed last and
    // wins the freshness gate.
    const out = await normalizeSnapshots(env.db, [newerId, olderId]);
    expect(out).toHaveLength(2);
    const rows = await env.db
      .select()
      .from(dailyHealthSummaries)
      .where(eq(dailyHealthSummaries.userId, TEST_OWNER_USER_ID));
    expect(rows[0]?.hrvAvg).toBe(50);
    expect(rows[0]?.hrvStatus).toBe("FRESH");
    expect(rows[0]?.hrvFromSnapshotId).toBe(newerId);
  });
});

describe.skipIf(!reachable)("activities upsert — bug-fix replay overwrites stale rows", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("re-running with a corrected activities payload overwrites the existing row", async () => {
    const runId = await seedRun(env, "act-replay");

    const original = await seedSnapshot(
      env,
      runId,
      "activities",
      {
        ActivitiesForDay: {
          payload: [
            {
              activityId: 999,
              activityName: "Tempo Run (initial)",
              activityType: { typeKey: "running" },
              startTimeGMT: "2026-05-10 06:00:00",
              duration: 1500,
              distance: 4000,
              averageHR: 130,
            },
          ],
        },
      },
      new Date("2026-05-10T08:00:00.000Z"),
      "1",
    );
    await normalizeSnapshots(env.db, [original]);

    const { activities } = await import("../db/schema");
    let rows = await env.db.select().from(activities);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.title).toBe("Tempo Run (initial)");
    expect(rows[0]?.distanceMeters).toBe(4000);

    // A corrected re-fetch (or a normalizer fix) replays with new values.
    const corrected = await seedSnapshot(
      env,
      runId,
      "activities",
      {
        ActivitiesForDay: {
          payload: [
            {
              activityId: 999,
              activityName: "Tempo Run (corrected)",
              activityType: { typeKey: "running" },
              startTimeGMT: "2026-05-10 06:00:00",
              duration: 1500,
              distance: 4250,
              averageHR: 138,
            },
          ],
        },
      },
      new Date("2026-05-10T20:00:00.000Z"),
      "2",
    );
    await normalizeSnapshots(env.db, [corrected]);

    rows = await env.db.select().from(activities);
    // Still one row (partial-unique on (user, source, source_activity_id)
    // dedupes), but its values are now the corrected ones.
    expect(rows).toHaveLength(1);
    expect(rows[0]?.title).toBe("Tempo Run (corrected)");
    expect(rows[0]?.distanceMeters).toBe(4250);
    expect(rows[0]?.avgHr).toBe(138);
  });

  it("activities entries lacking activityId are skipped (cannot dedupe → would duplicate on replay)", async () => {
    const runId = await seedRun(env, "act-no-id");
    const id = await seedSnapshot(
      env,
      runId,
      "activities",
      {
        ActivitiesForDay: {
          payload: [
            {
              // no activityId
              activityName: "Mystery Activity",
              activityType: { typeKey: "running" },
              startTimeGMT: "2026-05-10 07:00:00",
              duration: 1200,
            },
            {
              activityId: 7777,
              activityName: "Real Activity",
              activityType: { typeKey: "running" },
              startTimeGMT: "2026-05-10 08:00:00",
              duration: 1500,
            },
          ],
        },
      },
      new Date("2026-05-10T10:00:00.000Z"),
      "9",
    );

    // First normalize.
    await normalizeSnapshots(env.db, [id]);
    const { activities } = await import("../db/schema");
    let rows = await env.db
      .select()
      .from(activities)
      .where(eq(activities.userId, TEST_OWNER_USER_ID));
    // Only the row with activityId=7777 lands; the one without is skipped.
    const realRows = rows.filter((r) => r.sourceActivityId === "7777");
    expect(realRows).toHaveLength(1);
    expect(rows.filter((r) => r.title === "Mystery Activity")).toHaveLength(0);
    const totalAfterFirst = rows.length;

    // Replay → must NOT duplicate the activityId-less entry.
    await normalizeSnapshots(env.db, [id]);
    rows = await env.db
      .select()
      .from(activities)
      .where(eq(activities.userId, TEST_OWNER_USER_ID));
    expect(rows.length).toBe(totalAfterFirst);
  });
});
