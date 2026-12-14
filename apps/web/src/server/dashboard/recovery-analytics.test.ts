import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { analyticsSnapshots } from "../db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_USER_ID,
} from "../db/test-helpers";

import { getRecoveryAnalyticsForToday } from "./recovery-analytics";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;
const reachable = await isPostgresReachable();

function v2Row(date: string, overrides?: {
  hrvLowConf?: boolean;
  hrvMissing?: boolean;
  hrvDelta?: number | null;
  rhrDelta?: number | null;
  sleepDebt?: number | null;
  hrvObs?: number;
}) {
  const flags: string[] = [];
  if (overrides?.hrvLowConf) flags.push("hrv_baseline_low_confidence");
  if (overrides?.hrvMissing) flags.push("hrv_missing_today");
  return {
    userId: TEST_OWNER_USER_ID,
    date,
    windowDays: 28,
    metrics: {
      version: 2,
      hrv: {
        todayMs: overrides?.hrvMissing ? null : 56,
        baselineMedianMs: 70,
        deltaAbsoluteMs: overrides?.hrvDelta ?? -14,
        deltaPercent: -20,
      },
      rhr: {
        todayBpm: 56,
        baselineMedianBpm: 50,
        deltaAbsoluteBpm: overrides?.rhrDelta ?? 6,
        deltaPercent: 12,
      },
      sleep: {
        todayMinutes: 390,
        baselineMedianMinutes: 450,
        debtMinutes7d: overrides?.sleepDebt ?? 60,
      },
      load: {
        daily7dLoad: 0,
        daily14dLoad: 0,
        daily28dLoad: 0,
        acwr: { acute7d: 0, chronic28d: 0, ratio: null },
        weeklyVolumeChange: { thisWeekKm: 0, lastWeekKm: 0, deltaKm: 0, deltaPercent: null },
        hardDaySpacing: { daysSinceLastHardDay: null, hardDayCountIn28d: 0, hardDayLookbackDays: 28 },
      },
      running: { paceVsHr: { medianMetersPerMinutePerBpm: null, nQualifyingRuns: 0 } },
    },
    dataQuality: {
      sourceWindowDays: 28,
      hrv: { nObservations: overrides?.hrvObs ?? 27, lowConfidence: overrides?.hrvLowConf ?? false },
      rhr: { nObservations: 27, lowConfidence: false },
      sleep: { baselineNObservations: 28, recentNObservations: 7, lowConfidence: false },
      load: { nActivitiesIn28d: 0, lowConfidence: true },
      running: { nQualifyingRuns: 0, lowConfidence: true },
      flags,
    },
  };
}

function v1Row(date: string) {
  // Phase 6.0 row shape: identical recovery; no load/running keys.
  return {
    userId: TEST_OWNER_USER_ID,
    date,
    windowDays: 28,
    metrics: {
      version: 1,
      hrv: { todayMs: 60, baselineMedianMs: 70, deltaAbsoluteMs: -10, deltaPercent: -14.3 },
      rhr: { todayBpm: 52, baselineMedianBpm: 50, deltaAbsoluteBpm: 2, deltaPercent: 4 },
      sleep: { todayMinutes: 420, baselineMedianMinutes: 450, debtMinutes7d: 30 },
    },
    dataQuality: {
      sourceWindowDays: 28,
      hrv: { nObservations: 25, lowConfidence: false },
      rhr: { nObservations: 25, lowConfidence: false },
      sleep: { baselineNObservations: 28, recentNObservations: 7, lowConfidence: false },
      flags: [],
    },
  };
}

describe.skipIf(!reachable)("getRecoveryAnalyticsForToday", () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await createTestDb();
  });
  afterAll(async () => {
    if (env) await env.cleanup();
  });
  beforeEach(async () => {
    await env.db.delete(analyticsSnapshots);
  });

  it("returns null when no analytics_snapshots row exists", async () => {
    const result = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(result).toBeNull();
  });

  it("reads exact-match v2 row and maps deviation", async () => {
    await env.db.insert(analyticsSnapshots).values(v2Row("2026-05-10"));
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).not.toBeNull();
    expect(r!.date).toBe("2026-05-10");
    expect(r!.isStale).toBe(false);
    expect(r!.hrv.todayValue).toBe(56);
    expect(r!.hrv.baselineValue).toBe(70);
    expect(r!.hrv.deltaAbsolute).toBe(-14);
    expect(r!.hrv.lowConfidence).toBe(false);
    expect(r!.hrv.missingToday).toBe(false);
    expect(r!.rhr.deltaAbsolute).toBe(6);
    expect(r!.sleep.debtMinutes7d).toBe(60);
  });

  it("falls back to most-recent row with isStale=true when today has no row", async () => {
    await env.db.insert(analyticsSnapshots).values(v2Row("2026-05-08"));
    await env.db.insert(analyticsSnapshots).values(v2Row("2026-05-09"));
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).not.toBeNull();
    expect(r!.date).toBe("2026-05-09"); // most recent
    expect(r!.isStale).toBe(true);
  });

  it("accepts v1 rows (Phase 6.0) — recovery shape is unchanged", async () => {
    await env.db.insert(analyticsSnapshots).values(v1Row("2026-05-10"));
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).not.toBeNull();
    expect(r!.hrv.todayValue).toBe(60);
    expect(r!.hrv.baselineValue).toBe(70);
    expect(r!.sleep.debtMinutes7d).toBe(30);
  });

  it("surfaces low-confidence flag and observation count", async () => {
    await env.db.insert(analyticsSnapshots).values(
      v2Row("2026-05-10", { hrvLowConf: true, hrvObs: 8 }),
    );
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r!.hrv.lowConfidence).toBe(true);
    expect(r!.hrv.nObservations).toBe(8);
  });

  it("surfaces missingToday when hrv_missing_today flag is present", async () => {
    await env.db.insert(analyticsSnapshots).values(
      v2Row("2026-05-10", { hrvMissing: true }),
    );
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r!.hrv.missingToday).toBe(true);
    expect(r!.hrv.todayValue).toBeNull();
  });

  it("returns null when jsonb fails schema validation (defensive)", async () => {
    // Garbage row — wrong shape. Reader should refuse rather than crash the
    // dashboard render with a TypeError on undefined fields.
    await env.db.insert(analyticsSnapshots).values({
      userId: TEST_OWNER_USER_ID,
      date: "2026-05-10",
      windowDays: 28,
      metrics: { junk: true },
      dataQuality: { also: "junk" },
    });
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).toBeNull();
  });

  it("caps stale fallback at 7 days — older snapshot returns null", async () => {
    // Insert a row 8 days before todayLocal — outside the 7-day window cap.
    await env.db.insert(analyticsSnapshots).values(v2Row("2026-05-02"));
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).toBeNull();
  });

  it("accepts stale fallback inside 7-day cap (boundary: 7 days back)", async () => {
    await env.db.insert(analyticsSnapshots).values(v2Row("2026-05-03"));
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).not.toBeNull();
    expect(r!.isStale).toBe(true);
    expect(r!.date).toBe("2026-05-03");
  });

  it("logs structured error when jsonb validation fails", async () => {
    const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});
    await env.db.insert(analyticsSnapshots).values({
      userId: TEST_OWNER_USER_ID,
      date: "2026-05-10",
      windowDays: 28,
      metrics: { junk: true },
      dataQuality: { also: "junk" },
    });
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r).toBeNull();
    expect(consoleErr).toHaveBeenCalled();
    const sawValidationLog = consoleErr.mock.calls.some((args) => {
      const ctx = args[1] as { userId?: string; date?: string } | undefined;
      return ctx?.userId === TEST_OWNER_USER_ID && ctx?.date === "2026-05-10";
    });
    expect(sawValidationLog).toBe(true);
    consoleErr.mockRestore();
  });

  it("derives missingToday from canonical metric value, not flag string", async () => {
    // Build a row where todayMs is null but the flag string is intentionally
    // omitted — derived missingToday should still be true.
    const row = v2Row("2026-05-10");
    row.metrics.hrv.todayMs = null;
    row.dataQuality.flags = []; // no flag string
    await env.db.insert(analyticsSnapshots).values(row);
    const r = await getRecoveryAnalyticsForToday(env.db, TEST_OWNER_USER_ID, "2026-05-10");
    expect(r!.hrv.missingToday).toBe(true);
  });

  it("filters by userId — other users' rows are not returned", async () => {
    // FK forces the analytics row to reference a real user; insert as the
    // test owner, then QUERY with a different (non-existent) userId. The
    // WHERE clause must reject it cleanly with `null`, not surface the row.
    await env.db.insert(analyticsSnapshots).values(v2Row("2026-05-10"));
    const r = await getRecoveryAnalyticsForToday(env.db, "some-other-user", "2026-05-10");
    expect(r).toBeNull();
  });
});
