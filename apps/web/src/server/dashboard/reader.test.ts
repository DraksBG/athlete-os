import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  activities,
  dailyHealthSummaries,
  garminSyncRuns,
} from "../db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_USER_ID,
} from "../db/test-helpers";
import {
  getLatestActivity,
  getLatestHrv,
  getLatestRhr,
  getLatestSleep,
  getLatestSync,
  getWeekVolume,
  isRunningType,
  readDashboardForUser,
} from "./reader";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;
const reachable = await isPostgresReachable();

describe("isRunningType", () => {
  it("matches Garmin run-family typeKeys", () => {
    expect(isRunningType("running")).toBe(true);
    expect(isRunningType("trail_running")).toBe(true);
    expect(isRunningType("treadmill_running")).toBe(true);
    expect(isRunningType("virtual_run")).toBe(true);
  });
  it("excludes non-run activities", () => {
    expect(isRunningType("cycling")).toBe(false);
    expect(isRunningType("strength_training")).toBe(false);
    expect(isRunningType("swimming")).toBe(false);
  });
  it("does not match the substring 'turn' as if it were 'run'", () => {
    // Defensive — no current Garmin types contain 'turn', but the regex
    // exclusion prevents future drift.
    expect(isRunningType("turn_for_target")).toBe(false);
  });
});

describe.skipIf(!reachable)("dashboard reader (DB)", () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await createTestDb();
  });
  afterAll(async () => {
    if (env) await env.cleanup();
  });
  beforeEach(async () => {
    // Each test starts from a clean slate so ordering assertions are stable.
    await env.db.delete(activities);
    await env.db.delete(dailyHealthSummaries);
    await env.db.delete(garminSyncRuns);
  });

  describe("getLatestActivity", () => {
    it("returns null on empty DB", async () => {
      expect(await getLatestActivity(env.db, TEST_OWNER_USER_ID)).toBeNull();
    });

    it("returns the most-recently-started activity", async () => {
      await env.db.insert(activities).values([
        {
          userId: TEST_OWNER_USER_ID,
          source: "python-garminconnect",
          sourceActivityId: "older",
          type: "running",
          title: "Older run",
          startedAt: new Date("2026-05-08T07:00:00Z"),
          durationSeconds: 1800,
          distanceMeters: 5000,
        },
        {
          userId: TEST_OWNER_USER_ID,
          source: "python-garminconnect",
          sourceActivityId: "newer",
          type: "running",
          title: "Newer run",
          startedAt: new Date("2026-05-10T07:00:00Z"),
          durationSeconds: 2400,
          distanceMeters: 7000,
        },
      ]);
      const r = await getLatestActivity(env.db, TEST_OWNER_USER_ID);
      expect(r?.title).toBe("Newer run");
      expect(r?.distanceMeters).toBe(7000);
    });
  });

  describe("getWeekVolume", () => {
    const start = new Date("2026-05-04T00:00:00Z"); // 7-day window start (May 4)
    const end = new Date("2026-05-11T00:00:00Z"); // exclusive end (May 11 midnight)

    it("returns zero totals on empty range", async () => {
      const v = await getWeekVolume(env.db, TEST_OWNER_USER_ID, start, end);
      expect(v.count).toBe(0);
      expect(v.totalDistanceMeters).toBe(0);
      expect(v.runningDistanceMeters).toBe(0);
    });

    it("includes activities exactly at the inclusive lower bound", async () => {
      await env.db.insert(activities).values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "edge-low",
        type: "running",
        startedAt: start,
        distanceMeters: 1000,
        durationSeconds: 360,
      });
      const v = await getWeekVolume(env.db, TEST_OWNER_USER_ID, start, end);
      expect(v.count).toBe(1);
      expect(v.runningCount).toBe(1);
      expect(v.totalDistanceMeters).toBe(1000);
    });

    it("excludes activities exactly at the exclusive upper bound", async () => {
      await env.db.insert(activities).values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "edge-high",
        type: "running",
        startedAt: end, // half-open: end is exclusive.
        distanceMeters: 1000,
        durationSeconds: 360,
      });
      const v = await getWeekVolume(env.db, TEST_OWNER_USER_ID, start, end);
      expect(v.count).toBe(0);
    });

    it("aggregates totals separately for running vs non-running", async () => {
      await env.db.insert(activities).values([
        {
          userId: TEST_OWNER_USER_ID,
          source: "python-garminconnect",
          sourceActivityId: "a",
          type: "running",
          startedAt: new Date("2026-05-06T07:00:00Z"),
          distanceMeters: 5000,
          durationSeconds: 1800,
        },
        {
          userId: TEST_OWNER_USER_ID,
          source: "python-garminconnect",
          sourceActivityId: "b",
          type: "cycling",
          startedAt: new Date("2026-05-07T07:00:00Z"),
          distanceMeters: 30000,
          durationSeconds: 3600,
        },
      ]);
      const v = await getWeekVolume(env.db, TEST_OWNER_USER_ID, start, end);
      expect(v.count).toBe(2);
      expect(v.totalDistanceMeters).toBe(35000);
      expect(v.runningCount).toBe(1);
      expect(v.runningDistanceMeters).toBe(5000);
    });

    it("treats null distance/duration as zero, not error", async () => {
      await env.db.insert(activities).values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "null-fields",
        type: "running",
        startedAt: new Date("2026-05-06T07:00:00Z"),
        distanceMeters: null,
        durationSeconds: null,
      });
      const v = await getWeekVolume(env.db, TEST_OWNER_USER_ID, start, end);
      expect(v.count).toBe(1);
      expect(v.totalDistanceMeters).toBe(0);
      expect(v.totalDurationSeconds).toBe(0);
    });
  });

  describe("getLatestSleep / Hrv / Rhr — picks newest with the metric non-null", () => {
    beforeEach(async () => {
      // Day N+1 has all metrics NULL (e.g., partial sync); day N has the data.
      // The reader must skip the newer null row and pick the older complete row.
      await env.db.insert(dailyHealthSummaries).values([
        {
          userId: TEST_OWNER_USER_ID,
          date: "2026-05-09",
          restingHr: 52,
          hrvAvg: 65,
          sleepDurationMinutes: 420,
          sleepScore: 80,
          deepSleepMinutes: 60,
        },
        {
          userId: TEST_OWNER_USER_ID,
          date: "2026-05-10",
          // All metrics NULL — represents a partial sync.
        },
      ]);
    });

    it("getLatestSleep skips NULL rows", async () => {
      const r = await getLatestSleep(env.db, TEST_OWNER_USER_ID);
      expect(r?.forDate).toBe("2026-05-09");
      expect(r?.durationMinutes).toBe(420);
    });

    it("getLatestHrv skips NULL rows", async () => {
      const r = await getLatestHrv(env.db, TEST_OWNER_USER_ID);
      expect(r?.forDate).toBe("2026-05-09");
      expect(r?.avgMs).toBe(65);
    });

    it("getLatestRhr skips NULL rows", async () => {
      const r = await getLatestRhr(env.db, TEST_OWNER_USER_ID);
      expect(r?.forDate).toBe("2026-05-09");
      expect(r?.bpm).toBe(52);
    });

    it("returns null when no row has the metric", async () => {
      await env.db.delete(dailyHealthSummaries);
      await env.db.insert(dailyHealthSummaries).values({
        userId: TEST_OWNER_USER_ID,
        date: "2026-05-09",
      });
      expect(await getLatestSleep(env.db, TEST_OWNER_USER_ID)).toBeNull();
      expect(await getLatestHrv(env.db, TEST_OWNER_USER_ID)).toBeNull();
      expect(await getLatestRhr(env.db, TEST_OWNER_USER_ID)).toBeNull();
    });
  });

  describe("getLatestSync", () => {
    it("returns most recent run regardless of status", async () => {
      await env.db.insert(garminSyncRuns).values([
        {
          userId: TEST_OWNER_USER_ID,
          source: "python-garminconnect",
          syncType: "today",
          status: "success",
          startedAt: new Date("2026-05-09T03:00:00Z"),
          completedAt: new Date("2026-05-09T03:01:00Z"),
          itemCounts: { activities: 2, body_metrics: 1 },
          errors: [],
          warnings: [],
          idempotencyKey: "k-1",
          requestHash: "h-1",
          schemaVersion: 1,
        },
        {
          userId: TEST_OWNER_USER_ID,
          source: "python-garminconnect",
          syncType: "today",
          status: "failed",
          startedAt: new Date("2026-05-10T03:00:00Z"),
          completedAt: null,
          itemCounts: {},
          errors: [{ code: "boom" }, { code: "boom2" }],
          warnings: [{ code: "warn1" }],
          idempotencyKey: "k-2",
          requestHash: "h-2",
          schemaVersion: 1,
        },
      ]);
      const r = await getLatestSync(env.db, TEST_OWNER_USER_ID);
      expect(r?.status).toBe("failed");
      expect(r?.errorCount).toBe(2);
      expect(r?.warningCount).toBe(1);
      expect(r?.itemCountTotal).toBe(0);
      expect(r?.completedAt).toBeNull();
    });

    it("sums itemCounts numeric values into a total", async () => {
      await env.db.insert(garminSyncRuns).values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        syncType: "today",
        status: "success",
        startedAt: new Date("2026-05-10T03:00:00Z"),
        completedAt: new Date("2026-05-10T03:01:00Z"),
        itemCounts: { activities: 3, daily_health: 2, body_metrics: 1 },
        errors: [],
        warnings: [],
        idempotencyKey: "k-3",
        requestHash: "h-3",
        schemaVersion: 1,
      });
      const r = await getLatestSync(env.db, TEST_OWNER_USER_ID);
      expect(r?.itemCountTotal).toBe(6);
    });

    it("returns null on empty table", async () => {
      expect(await getLatestSync(env.db, TEST_OWNER_USER_ID)).toBeNull();
    });
  });

  describe("readDashboardForUser", () => {
    it("composes a snapshot with TZ-aware today + 7-day window", async () => {
      // Insert one activity inside the 7-day window for Sofia tz on 2026-05-10.
      await env.db.insert(activities).values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "today-run",
        type: "running",
        startedAt: new Date("2026-05-09T07:00:00Z"),
        distanceMeters: 8000,
        durationSeconds: 2700,
      });
      const snap = await readDashboardForUser(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T18:00:00Z"),
        "Europe/Sofia",
      );
      expect(snap.tz).toBe("Europe/Sofia");
      expect(snap.todayLocal).toBe("2026-05-10");
      expect(snap.weekVolume.runningCount).toBe(1);
      expect(snap.weekVolume.runningDistanceMeters).toBe(8000);
      expect(snap.latestActivity?.title).toBeNull();
    });

    it("falls back to UTC when tz is null", async () => {
      const snap = await readDashboardForUser(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T01:00:00Z"),
        null,
      );
      expect(snap.tz).toBe("UTC");
      expect(snap.todayLocal).toBe("2026-05-10");
    });
  });
});
