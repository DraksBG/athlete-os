import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { activities, analyticsSnapshots, dailyHealthSummaries } from "../db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_USER_ID,
} from "../db/test-helpers";
import {
  computeDailyAnalyticsSnapshot,
  recomputeRange,
  upsertSnapshot,
  type DailyAnalyticsSnapshot,
} from "./snapshot";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;
const reachable = await isPostgresReachable();

function dailyRow(date: string, fields: Partial<{ hrvAvg: number; restingHr: number; sleepDurationMinutes: number }>) {
  return { userId: TEST_OWNER_USER_ID, date, ...fields };
}

function activityRow(p: {
  startedAt: Date;
  type?: string;
  trainingLoad?: number;
  distanceMeters?: number;
  durationSeconds?: number;
  aerobicTrainingEffect?: number;
  avgPaceSecPerKm?: number;
  avgHr?: number;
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
    avgPaceSecPerKm: p.avgPaceSecPerKm ?? null,
    avgHr: p.avgHr ?? null,
  };
}

describe.skipIf(!reachable)("daily analytics snapshot orchestration", () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await createTestDb();
  });
  afterAll(async () => {
    if (env) await env.cleanup();
  });
  beforeEach(async () => {
    await env.db.delete(analyticsSnapshots);
    await env.db.delete(dailyHealthSummaries);
    await env.db.delete(activities);
  });

  describe("computeDailyAnalyticsSnapshot", () => {
    it("flags every metric as missing when daily_health_summaries is empty", async () => {
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T12:00:00Z"),
        null,
      );
      expect(snap.date).toBe("2026-05-10");
      expect(snap.windowDays).toBe(28);
      expect(snap.metrics.version).toBe(2);
      expect(snap.metrics.hrv.todayMs).toBeNull();
      expect(snap.metrics.rhr.todayBpm).toBeNull();
      expect(snap.metrics.sleep.todayMinutes).toBeNull();
      expect(snap.dataQuality.hrv.lowConfidence).toBe(true);
      expect(snap.dataQuality.rhr.lowConfidence).toBe(true);
      expect(snap.dataQuality.flags).toEqual(
        expect.arrayContaining([
          "hrv_baseline_low_confidence",
          "rhr_baseline_low_confidence",
          "sleep_debt_low_confidence",
          "hrv_missing_today",
          "rhr_missing_today",
          "sleep_missing_today",
        ]),
      );
    });

    it("computes baseline + deviation when 28 days of data exist (UTC tz)", async () => {
      const seed: { userId: string; date: string; [k: string]: unknown }[] = [];
      // 28 days of constant values ending 2026-05-10. Today = lower than baseline.
      for (let i = 27; i >= 1; i--) {
        const dt = new Date(Date.UTC(2026, 4, 10) - i * 86400000);
        const dateStr = dt.toISOString().slice(0, 10);
        seed.push(dailyRow(dateStr, { hrvAvg: 70, restingHr: 50, sleepDurationMinutes: 450 }));
      }
      seed.push(dailyRow("2026-05-10", { hrvAvg: 56, restingHr: 56, sleepDurationMinutes: 390 }));
      await env.db.insert(dailyHealthSummaries).values(seed);

      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T12:00:00Z"),
        null,
      );
      expect(snap.metrics.hrv.todayMs).toBe(56);
      expect(snap.metrics.hrv.baselineMedianMs).toBe(70);
      expect(snap.metrics.hrv.deltaAbsoluteMs).toBe(-14);
      expect(snap.metrics.rhr.deltaAbsoluteBpm).toBe(6);
      expect(snap.dataQuality.hrv.lowConfidence).toBe(false);
      expect(snap.dataQuality.flags).not.toContain("hrv_baseline_low_confidence");
      // Last 7 days at 390 vs 450 baseline: 6 prior days at 450 + today at 390.
      // recent7 = [..6 days @ 450, 1 day @ 390], debt = 6*0 + 1*60 = 60.
      expect(snap.metrics.sleep.debtMinutes7d).toBe(60);
    });

    it("excludes today from the HRV/RHR baseline (per post-impl design review SHOULD-FIX)", async () => {
      // 14 prior days at 70 + today at 0. If today were included, baseline
      // would shift downward. Excluding today, baseline must be 70 exactly.
      const seed: { userId: string; date: string; [k: string]: unknown }[] = [];
      for (let i = 14; i >= 1; i--) {
        const dt = new Date(Date.UTC(2026, 4, 10) - i * 86400000);
        const dateStr = dt.toISOString().slice(0, 10);
        seed.push(dailyRow(dateStr, { hrvAvg: 70, restingHr: 50 }));
      }
      seed.push(dailyRow("2026-05-10", { hrvAvg: 0, restingHr: 0 }));
      await env.db.insert(dailyHealthSummaries).values(seed);

      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T12:00:00Z"),
        null,
      );
      expect(snap.metrics.hrv.todayMs).toBe(0);
      expect(snap.metrics.hrv.baselineMedianMs).toBe(70);
      expect(snap.metrics.rhr.baselineMedianBpm).toBe(50);
      // 14 prior obs, NOT 15 — today is excluded from the baseline window.
      expect(snap.dataQuality.hrv.nObservations).toBe(14);
      expect(snap.dataQuality.rhr.nObservations).toBe(14);
      expect(snap.dataQuality.hrv.lowConfidence).toBe(false);
    });

    it("respects athlete TZ for the 'today' boundary", async () => {
      // 23:30 UTC May 10 → already May 11 in Sofia.
      await env.db.insert(dailyHealthSummaries).values([
        dailyRow("2026-05-10", { hrvAvg: 80 }),
        dailyRow("2026-05-11", { hrvAvg: 60 }),
      ]);
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T23:30:00Z"),
        "Europe/Sofia",
      );
      expect(snap.date).toBe("2026-05-11");
      expect(snap.metrics.hrv.todayMs).toBe(60);
    });
  });

  describe("upsertSnapshot — idempotency on (user_id, date, window_days)", () => {
    function fixture(date: string): DailyAnalyticsSnapshot {
      return {
        userId: TEST_OWNER_USER_ID,
        date,
        windowDays: 28,
        metrics: {
          version: 2,
          hrv: { todayMs: 65, baselineMedianMs: 70, deltaAbsoluteMs: -5, deltaPercent: -7 },
          rhr: { todayBpm: 52, baselineMedianBpm: 50, deltaAbsoluteBpm: 2, deltaPercent: 4 },
          sleep: { todayMinutes: 420, baselineMedianMinutes: 450, debtMinutes7d: 30 },
          load: {
            daily7dLoad: 350,
            daily14dLoad: 700,
            daily28dLoad: 1400,
            acwr: { acute7d: 50, chronic28d: 50, ratio: 1 },
            weeklyVolumeChange: { thisWeekKm: 40, lastWeekKm: 35, deltaKm: 5, deltaPercent: 14.3 },
            hardDaySpacing: { daysSinceLastHardDay: 2, hardDayCountIn28d: 4, hardDayLookbackDays: 28 },
          },
          running: {
            paceVsHr: { medianMetersPerMinutePerBpm: 1.4, nQualifyingRuns: 8 },
          },
        },
        dataQuality: {
          sourceWindowDays: 28,
          hrv: { nObservations: 27, lowConfidence: false },
          rhr: { nObservations: 27, lowConfidence: false },
          sleep: { baselineNObservations: 28, recentNObservations: 7, lowConfidence: false },
          load: { nActivitiesIn28d: 12, lowConfidence: false },
          running: { nQualifyingRuns: 8, lowConfidence: false },
          flags: [],
        },
      };
    }

    it("inserts a fresh row on first call", async () => {
      await upsertSnapshot(env.db, fixture("2026-05-10"));
      const rows = await env.db.select().from(analyticsSnapshots);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.date).toBe("2026-05-10");
      expect(rows[0]?.windowDays).toBe(28);
    });

    it("updates the existing row on second call (no duplicate)", async () => {
      await upsertSnapshot(env.db, fixture("2026-05-10"));
      const updated = fixture("2026-05-10");
      updated.metrics.hrv.todayMs = 99;
      await upsertSnapshot(env.db, updated);
      const rows = await env.db.select().from(analyticsSnapshots);
      expect(rows).toHaveLength(1);
      const metrics = rows[0]?.metrics as { hrv: { todayMs: number } };
      expect(metrics.hrv.todayMs).toBe(99);
    });
  });

  describe("recomputeRange — explicit callable, NOT wired into ingest", () => {
    it("writes one row per provided date", async () => {
      // Seed enough history that the baseline doesn't get flagged low-conf.
      const seed: { userId: string; date: string; [k: string]: unknown }[] = [];
      for (let i = 0; i < 28; i++) {
        const dt = new Date(Date.UTC(2026, 3, 13) + i * 86400000); // April 13 .. May 10
        const dateStr = dt.toISOString().slice(0, 10);
        seed.push(dailyRow(dateStr, { hrvAvg: 70, restingHr: 50, sleepDurationMinutes: 450 }));
      }
      await env.db.insert(dailyHealthSummaries).values(seed);

      await recomputeRange(env.db, TEST_OWNER_USER_ID, null, [
        "2026-05-09",
        "2026-05-10",
      ]);

      const rows = await env.db
        .select()
        .from(analyticsSnapshots)
        .orderBy(analyticsSnapshots.date);
      expect(rows.map((r) => r.date)).toEqual(["2026-05-09", "2026-05-10"]);
      expect(rows.every((r) => r.windowDays === 28)).toBe(true);
    });

    it("is idempotent — second call updates rather than inserts", async () => {
      await env.db.insert(dailyHealthSummaries).values([
        dailyRow("2026-05-10", { hrvAvg: 70, restingHr: 50, sleepDurationMinutes: 450 }),
      ]);
      await recomputeRange(env.db, TEST_OWNER_USER_ID, null, ["2026-05-10"]);
      await recomputeRange(env.db, TEST_OWNER_USER_ID, null, ["2026-05-10"]);
      const rows = await env.db.select().from(analyticsSnapshots);
      expect(rows).toHaveLength(1);
    });

    it("recomputes across DST spring-forward without skipping the transition day", async () => {
      // March 8 2026 is the spring-forward day in NY. Verify all three dates
      // around the transition produce snapshots whose `date` matches the
      // input — i.e. the noon-LOCAL construction in recomputeRange is
      // DST-correct, NOT off-by-one inside the transition day.
      await env.db.insert(dailyHealthSummaries).values([
        dailyRow("2026-03-07", { hrvAvg: 70 }),
        dailyRow("2026-03-08", { hrvAvg: 65 }),
        dailyRow("2026-03-09", { hrvAvg: 60 }),
      ]);
      await recomputeRange(env.db, TEST_OWNER_USER_ID, "America/New_York", [
        "2026-03-07",
        "2026-03-08",
        "2026-03-09",
      ]);
      const rows = await env.db
        .select()
        .from(analyticsSnapshots)
        .orderBy(analyticsSnapshots.date);
      expect(rows.map((r) => r.date)).toEqual([
        "2026-03-07",
        "2026-03-08",
        "2026-03-09",
      ]);
    });

    it("correctly computes for a far-east TZ that crosses the date line vs UTC noon", async () => {
      // Pacific/Apia is UTC+13 in May 2026. With UTC-noon "as-of",
      // 2026-05-10T12:00:00Z would resolve to 2026-05-11 in Apia.
      // The local-noon construction in recomputeRange must avoid that off-by-one.
      await env.db.insert(dailyHealthSummaries).values([
        dailyRow("2026-05-10", { hrvAvg: 60 }),
      ]);
      await recomputeRange(env.db, TEST_OWNER_USER_ID, "Pacific/Apia", ["2026-05-10"]);
      const rows = await env.db.select().from(analyticsSnapshots);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.date).toBe("2026-05-10");
    });
  });

  describe("Phase 6.1 — load + running integration", () => {
    it("includes load + running keys in the snapshot at metrics.version=2", async () => {
      await env.db.insert(activities).values([
        activityRow({
          startedAt: new Date("2026-05-10T08:00:00Z"),
          type: "running",
          trainingLoad: 80,
          distanceMeters: 10000,
          durationSeconds: 3000,
          aerobicTrainingEffect: 4.2,
          avgPaceSecPerKm: 300,
          avgHr: 150,
        }),
        activityRow({
          startedAt: new Date("2026-05-08T08:00:00Z"),
          type: "running",
          trainingLoad: 50,
          distanceMeters: 6000,
          durationSeconds: 1800,
          avgPaceSecPerKm: 320,
          avgHr: 140,
        }),
      ]);
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T18:00:00Z"),
        null,
      );
      expect(snap.metrics.version).toBe(2);
      // 7d load = 80 + 50 = 130. acute = 130/7. chronic = 130/28.
      expect(snap.metrics.load.daily7dLoad).toBe(130);
      expect(snap.metrics.load.daily28dLoad).toBe(130);
      expect(snap.metrics.load.acwr.ratio).toBeCloseTo((130 / 7) / (130 / 28), 5);
      // weeklyVolume: this week has 16km (10+6); last week has 0km.
      expect(snap.metrics.load.weeklyVolumeChange.thisWeekKm).toBe(16);
      expect(snap.metrics.load.weeklyVolumeChange.lastWeekKm).toBe(0);
      expect(snap.metrics.load.weeklyVolumeChange.deltaPercent).toBeNull();
      // 5/10 is hard (TE>=4 OR TL>=75); 5/8 is not.
      expect(snap.metrics.load.hardDaySpacing.daysSinceLastHardDay).toBe(0);
      expect(snap.metrics.load.hardDaySpacing.hardDayCountIn28d).toBe(1);
      expect(snap.metrics.running.paceVsHr.nQualifyingRuns).toBe(2);
      expect(snap.metrics.running.paceVsHr.medianMetersPerMinutePerBpm).not.toBeNull();
      expect(snap.dataQuality.load.nActivitiesIn28d).toBe(2);
    });

    it("flags load_no_activities_28d when no activities", async () => {
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T20:00:00Z"),
        null,
      );
      expect(snap.dataQuality.flags).toContain("load_no_activities_28d");
      expect(snap.dataQuality.load.lowConfidence).toBe(true);
      // 20:00 UTC, after 18:00 cutoff → load_today_partial does NOT fire.
      expect(snap.dataQuality.flags).not.toContain("load_today_partial");
    });

    it("flags load_today_partial before 18:00 athlete-local", async () => {
      // 09:00 UTC, no tz override → UTC, hour=9 < 18.
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T09:00:00Z"),
        null,
      );
      expect(snap.dataQuality.flags).toContain("load_today_partial");
    });

    it("flags load_today_partial at exactly midnight local (regression: Intl '24' edge)", async () => {
      // 22:00 UTC = 00:00 next-day in Sofia (UTC+2 in May 2026).
      // Some Intl configs render that as "24" — without normalization,
      // Number("24")=24 would skip the < 18 check.
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T22:00:00Z"),
        "Europe/Sofia",
      );
      expect(snap.date).toBe("2026-05-11");
      expect(snap.dataQuality.flags).toContain("load_today_partial");
    });

    it("respects athlete tz when binning activities by local day", async () => {
      // 2026-05-10T22:30Z → 2026-05-11T01:30 in Sofia.
      // The activity's training_load should land on 5/11 in Sofia, not 5/10.
      await env.db.insert(activities).values([
        activityRow({
          startedAt: new Date("2026-05-10T22:30:00Z"),
          type: "running",
          trainingLoad: 60,
        }),
      ]);
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-11T08:00:00Z"),
        "Europe/Sofia",
      );
      expect(snap.date).toBe("2026-05-11");
      expect(snap.metrics.load.daily7dLoad).toBe(60);
      // It's "today" (5/11) so daysSinceLastHardDay would be 0 if hard, but
      // load=60 < 75 and TE is null so NOT a hard day.
      expect(snap.metrics.load.hardDaySpacing.daysSinceLastHardDay).toBeNull();
    });

    it("flags pace_vs_hr_low_confidence when fewer than 4 qualifying runs", async () => {
      await env.db.insert(activities).values([
        activityRow({
          startedAt: new Date("2026-05-09T08:00:00Z"),
          type: "running",
          durationSeconds: 1800,
          distanceMeters: 6000,
          avgPaceSecPerKm: 300,
          avgHr: 150,
        }),
      ]);
      const snap = await computeDailyAnalyticsSnapshot(
        env.db,
        TEST_OWNER_USER_ID,
        new Date("2026-05-10T20:00:00Z"),
        null,
      );
      expect(snap.metrics.running.paceVsHr.nQualifyingRuns).toBe(1);
      expect(snap.dataQuality.flags).toContain("pace_vs_hr_low_confidence");
      expect(snap.dataQuality.running.lowConfidence).toBe(true);
    });
  });
});
