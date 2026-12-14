import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { analyticsSnapshots, recommendations } from "../db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_USER_ID,
} from "../db/test-helpers";

import { getOrComputeRecommendation } from "./reader";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;
const reachable = await isPostgresReachable();

const NOW_UTC = new Date("2026-05-10T12:00:00Z");
const NOW_LOCAL = "2026-05-10";

function v2Row(date: string) {
  return {
    userId: TEST_OWNER_USER_ID,
    date,
    windowDays: 28,
    metrics: {
      version: 2,
      hrv: { todayMs: 56, baselineMedianMs: 70, deltaAbsoluteMs: -14, deltaPercent: -5 },
      rhr: { todayBpm: 56, baselineMedianBpm: 50, deltaAbsoluteBpm: 6, deltaPercent: 4 },
      sleep: { todayMinutes: 420, baselineMedianMinutes: 450, debtMinutes7d: 0 },
      load: {
        daily7dLoad: 0,
        daily14dLoad: 0,
        daily28dLoad: 0,
        acwr: { acute7d: 0, chronic28d: 0, ratio: 1.0 },
        weeklyVolumeChange: { thisWeekKm: 0, lastWeekKm: 0, deltaKm: 0, deltaPercent: null },
        hardDaySpacing: { daysSinceLastHardDay: null, hardDayCountIn28d: 0, hardDayLookbackDays: 28 },
      },
      running: { paceVsHr: { medianMetersPerMinutePerBpm: null, nQualifyingRuns: 0 } },
    },
    dataQuality: {
      sourceWindowDays: 28,
      hrv: { nObservations: 27, lowConfidence: false },
      rhr: { nObservations: 27, lowConfidence: false },
      sleep: { baselineNObservations: 28, recentNObservations: 7, lowConfidence: false },
      load: { nActivitiesIn28d: 0, lowConfidence: true },
      running: { nQualifyingRuns: 0, lowConfidence: true },
      flags: [],
    },
  };
}

describe.skipIf(!reachable)("getOrComputeRecommendation", () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await createTestDb();
  });
  afterAll(async () => {
    if (env) await env.cleanup();
  });
  beforeEach(async () => {
    await env.db.delete(recommendations);
    await env.db.delete(analyticsSnapshots);
  });

  it("returns the cached row when one exists for today", async () => {
    await env.db.insert(recommendations).values({
      userId: TEST_OWNER_USER_ID,
      date: NOW_LOCAL,
      targetDate: NOW_LOCAL,
      readinessScore: 75,
      readinessZone: "good",
      recommendationType: "easy_run",
      sessionTitle: "Easy aerobic run",
      sessionDetails: { durationMinutes: 40, targetHrZone: "Z2", targetPace: null, strengthPrescription: null, notes: "" },
      riskLevel: "low",
      confidence: "high",
      deterministicReasons: ["readiness 75/100 → good (high confidence)"],
      positiveSignals: ["HRV +5% vs baseline"],
      cautionSignals: [],
      dataQualityWarnings: [],
    });
    const r = await getOrComputeRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null, NOW_LOCAL);
    expect(r).not.toBeNull();
    expect(r!.type).toBe("easy_run");
    expect(r!.readinessScore).toBe(75);
  });

  it("computes + persists when no row exists for today", async () => {
    await env.db.insert(analyticsSnapshots).values([v2Row(NOW_LOCAL)]);
    const r = await getOrComputeRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null, NOW_LOCAL);
    expect(r).not.toBeNull();
    const rows = await env.db.select().from(recommendations);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.targetDate).toBe(NOW_LOCAL);
  });

  it("returns null when compute fails (no analytics, no checkin → manual_review_needed but persisted)", async () => {
    // Even with no analytics, the orchestrator persists a manual_review_needed
    // row. The reader should return that, not null.
    const r = await getOrComputeRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null, NOW_LOCAL);
    expect(r).not.toBeNull();
    expect(r!.type).toBe("manual_review_needed");
  });

  it("does not double-write — calling twice yields one row", async () => {
    await env.db.insert(analyticsSnapshots).values([v2Row(NOW_LOCAL)]);
    await getOrComputeRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null, NOW_LOCAL);
    await getOrComputeRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null, NOW_LOCAL);
    const rows = await env.db.select().from(recommendations);
    expect(rows).toHaveLength(1);
  });
});
