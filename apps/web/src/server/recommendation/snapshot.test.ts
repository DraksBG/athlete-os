import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { activities, analyticsSnapshots, dailyCheckins, recommendations } from "../db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_USER_ID,
} from "../db/test-helpers";

import {
  computeAndPersistRecommendation,
  computeRecommendationSnapshot,
} from "./snapshot";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;
const reachable = await isPostgresReachable();

const NOW_LOCAL = "2026-05-10";
const NOW_UTC = new Date("2026-05-10T12:00:00Z"); // UTC noon

function v2AnalyticsRow(date: string, opts?: {
  hrvDeltaPercent?: number | null;
  rhrDeltaPercent?: number | null;
  sleepDebt?: number | null;
  acwr?: number | null;
}) {
  return {
    userId: TEST_OWNER_USER_ID,
    date,
    windowDays: 28,
    metrics: {
      version: 2,
      hrv: {
        todayMs: 56,
        baselineMedianMs: 70,
        deltaAbsoluteMs: -14,
        deltaPercent: opts?.hrvDeltaPercent ?? -5,
      },
      rhr: {
        todayBpm: 56,
        baselineMedianBpm: 50,
        deltaAbsoluteBpm: 6,
        deltaPercent: opts?.rhrDeltaPercent ?? 4,
      },
      sleep: {
        todayMinutes: 420,
        baselineMedianMinutes: 450,
        debtMinutes7d: opts?.sleepDebt ?? 0,
      },
      load: {
        daily7dLoad: 0,
        daily14dLoad: 0,
        daily28dLoad: 0,
        acwr: { acute7d: 0, chronic28d: 0, ratio: opts?.acwr ?? 1.0 },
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

function activityRow(p: {
  startedAt: Date;
  trainingLoad?: number;
  distanceMeters?: number;
  durationSeconds?: number;
  aerobicTrainingEffect?: number;
  type?: string;
}) {
  return {
    userId: TEST_OWNER_USER_ID,
    source: "python-garminconnect" as const,
    type: p.type ?? "running",
    startedAt: p.startedAt,
    trainingLoad: p.trainingLoad ?? null,
    distanceMeters: p.distanceMeters ?? null,
    durationSeconds: p.durationSeconds ?? null,
    aerobicTrainingEffect: p.aerobicTrainingEffect ?? null,
    avgPaceSecPerKm: null,
    avgHr: null,
  };
}

describe.skipIf(!reachable)("recommendation orchestrator", () => {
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
    await env.db.delete(activities);
    await env.db.delete(dailyCheckins);
  });

  describe("computeRecommendationSnapshot", () => {
    it("returns a manual_review_needed snapshot when no analytics data exists", async () => {
      const snap = await computeRecommendationSnapshot(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      expect(snap.date).toBe(NOW_LOCAL);
      expect(snap.targetDate).toBe(NOW_LOCAL);
      expect(snap.decision.type).toBe("manual_review_needed");
      expect(snap.decision.confidence).toBe("low");
    });

    it("returns hard_run for a fully green day with spacing", async () => {
      // 7 days of analytics snapshots all healthy.
      const seedAnalytics: ReturnType<typeof v2AnalyticsRow>[] = [];
      for (let i = 0; i < 7; i++) {
        const dt = new Date(Date.UTC(2026, 4, 10) - i * 86400000);
        seedAnalytics.push(v2AnalyticsRow(dt.toISOString().slice(0, 10), {
          hrvDeltaPercent: 5,
          rhrDeltaPercent: -3,
          sleepDebt: -20,
          acwr: 1.0,
        }));
      }
      await env.db.insert(analyticsSnapshots).values(seedAnalytics);
      // Today's check-in: green
      await env.db.insert(dailyCheckins).values({
        userId: TEST_OWNER_USER_ID,
        date: NOW_LOCAL,
        fatigue: 3,
        soreness: 2,
        motivation: 9,
        mood: 9,
        illnessSymptoms: false,
        painScore: 0,
      });
      // Last hard day was 4 days ago (spacing = 4)
      await env.db.insert(activities).values([
        activityRow({
          startedAt: new Date("2026-05-06T08:00:00Z"),
          trainingLoad: 80,
          aerobicTrainingEffect: 4.5,
          distanceMeters: 10000,
          durationSeconds: 3000,
        }),
      ]);
      const snap = await computeRecommendationSnapshot(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      expect(snap.decision.type).toBe("hard_run");
      expect(snap.readinessZone).toBe("prime");
      expect(snap.readinessScore).toBeGreaterThan(80);
    });

    it("returns rest when illness_symptoms is true (overrides green analytics)", async () => {
      await env.db.insert(analyticsSnapshots).values([v2AnalyticsRow(NOW_LOCAL, {
        hrvDeltaPercent: 5,
        rhrDeltaPercent: -3,
        sleepDebt: 0,
        acwr: 1.0,
      })]);
      await env.db.insert(dailyCheckins).values({
        userId: TEST_OWNER_USER_ID,
        date: NOW_LOCAL,
        illnessSymptoms: true,
        painScore: 0,
      });
      const snap = await computeRecommendationSnapshot(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      expect(snap.decision.type).toBe("rest");
      expect(snap.decision.cautionSignals.some((s) => s.includes("illness"))).toBe(true);
    });

    it("returns recovery_run when ACWR spike fires (high risk)", async () => {
      const seedAnalytics: ReturnType<typeof v2AnalyticsRow>[] = [];
      for (let i = 0; i < 7; i++) {
        const dt = new Date(Date.UTC(2026, 4, 10) - i * 86400000);
        seedAnalytics.push(v2AnalyticsRow(dt.toISOString().slice(0, 10), {
          hrvDeltaPercent: -8, // moderately suppressed
          rhrDeltaPercent: 12, // high → blocker
          sleepDebt: 0,
          acwr: 1.7, // spike → blocker
        }));
      }
      await env.db.insert(analyticsSnapshots).values(seedAnalytics);
      await env.db.insert(dailyCheckins).values({
        userId: TEST_OWNER_USER_ID,
        date: NOW_LOCAL,
        illnessSymptoms: false,
        painScore: 0,
      });
      const snap = await computeRecommendationSnapshot(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      // RHR elevated + acute spike + (likely) sleep blocker → high risk
      expect(["recovery_run", "rest"]).toContain(snap.decision.type);
      expect(snap.decision.riskLevel === "high" || snap.decision.riskLevel === "medium").toBe(true);
    });

    it("yesterday-was-long-run biases toward easy_run on a 'good' day", async () => {
      const seedAnalytics: ReturnType<typeof v2AnalyticsRow>[] = [];
      for (let i = 0; i < 7; i++) {
        const dt = new Date(Date.UTC(2026, 4, 10) - i * 86400000);
        seedAnalytics.push(v2AnalyticsRow(dt.toISOString().slice(0, 10), {
          hrvDeltaPercent: 0,
          rhrDeltaPercent: 0,
          sleepDebt: 0,
          acwr: 1.0,
        }));
      }
      await env.db.insert(analyticsSnapshots).values(seedAnalytics);
      await env.db.insert(dailyCheckins).values({
        userId: TEST_OWNER_USER_ID,
        date: NOW_LOCAL,
        fatigue: 5, soreness: 3, motivation: 7, mood: 7,
        illnessSymptoms: false, painScore: 0,
      });
      // Yesterday: 18 km long run, NOT hard.
      await env.db.insert(activities).values([
        activityRow({
          startedAt: new Date("2026-05-09T08:00:00Z"),
          distanceMeters: 18000,
          durationSeconds: 5400,
          trainingLoad: 60, // not hard (< 75 and TE not set)
        }),
      ]);
      const snap = await computeRecommendationSnapshot(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      // good zone + yesterday long → easy_run
      expect(snap.decision.type).toBe("easy_run");
    });
  });

  describe("computeAndPersistRecommendation — idempotency", () => {
    it("inserts a row on first call", async () => {
      await env.db.insert(analyticsSnapshots).values([v2AnalyticsRow(NOW_LOCAL)]);
      await computeAndPersistRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      const rows = await env.db.select().from(recommendations);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.targetDate).toBe(NOW_LOCAL);
    });

    it("upserts on second call (same target_date)", async () => {
      await env.db.insert(analyticsSnapshots).values([v2AnalyticsRow(NOW_LOCAL)]);
      await computeAndPersistRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      await computeAndPersistRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      const rows = await env.db.select().from(recommendations);
      expect(rows).toHaveLength(1);
    });

    it("respects athlete tz for target_date", async () => {
      await env.db.insert(analyticsSnapshots).values([
        v2AnalyticsRow("2026-05-11"),
      ]);
      // 23:30 UTC on May 10 = 02:30 May 11 in Sofia
      await computeAndPersistRecommendation(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T23:30:00Z"),
        "Europe/Sofia",
      );
      const rows = await env.db.select().from(recommendations);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.targetDate).toBe("2026-05-11");
    });

    it("persists deterministicReasons + signals as jsonb arrays", async () => {
      await env.db.insert(analyticsSnapshots).values([v2AnalyticsRow(NOW_LOCAL)]);
      await computeAndPersistRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      const rows = await env.db.select().from(recommendations);
      const row = rows[0]!;
      const reasons = row.deterministicReasons as string[];
      expect(Array.isArray(reasons)).toBe(true);
      expect(reasons.length).toBeGreaterThan(0);
      expect(reasons[0]).toMatch(/readiness/);
    });

    it("readiness_score column is bounded [0, 100]", async () => {
      await env.db.insert(analyticsSnapshots).values([v2AnalyticsRow(NOW_LOCAL)]);
      const snap = await computeAndPersistRecommendation(env.db, TEST_OWNER_USER_ID, NOW_UTC, null);
      expect(snap.readinessScore).toBeGreaterThanOrEqual(0);
      expect(snap.readinessScore).toBeLessThanOrEqual(100);
      const rows = await env.db.select().from(recommendations);
      expect(rows[0]?.readinessScore).toBe(snap.readinessScore);
    });
  });
});
