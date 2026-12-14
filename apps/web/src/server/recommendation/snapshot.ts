// Phase 7.3 — Recommendation orchestrator + persistence.
//
// Reads:
//   - analytics_snapshots (today + 6 prior days for the 3-day HRV trend
//     and previous-day-hard check)
//   - daily_checkins (today's row for illness/pain/fatigue)
//   - activities (last 7 days for "days since last hard day" and
//     "yesterday was long run")
// Composes ReadinessInputs / BlockerInputs / RecommendationInputs DTOs and
// runs the pure recommendation engine. Idempotent upsert by (user_id, target_date).

import { and, desc, eq, gte, lt, lte } from "drizzle-orm";
import { z } from "zod";

import type { Db } from "@/server/db/client";
import {
  activities as activitiesTable,
  analyticsSnapshots,
  dailyCheckins,
  recommendations,
} from "@/server/db/schema";

import {
  dailyTrainingSeries,
  hardDaySpacing,
  type ActivityRow,
} from "@/server/analytics/load";
import { localMidnightDaysBefore, resolveToday } from "@/server/dashboard/today";

import { evaluateBlockers, type BlockerInputs } from "./blockers";
import { computeReadiness, type ReadinessInputs } from "./readiness";
import { buildRecommendation, type RecommendationDecision } from "./templates";

const HISTORY_DAYS = 7;
const RECOVERY_WINDOW_DAYS = 28;
const LONG_RUN_DISTANCE_M = 15000;

// Same Zod schemas the dashboard reader uses (Phase 6.3) — keep recovery
// validation narrow to recovery fields. Extra keys (load/running) are
// permitted via passthrough.
const recoveryMetricsSchema = z
  .object({
    version: z.union([z.literal(1), z.literal(2)]),
    hrv: z.object({
      todayMs: z.number().nullable(),
      baselineMedianMs: z.number().nullable(),
      deltaAbsoluteMs: z.number().nullable(),
      deltaPercent: z.number().nullable(),
    }),
    rhr: z.object({
      todayBpm: z.number().nullable(),
      baselineMedianBpm: z.number().nullable(),
      deltaAbsoluteBpm: z.number().nullable(),
      deltaPercent: z.number().nullable(),
    }),
    sleep: z.object({
      todayMinutes: z.number().nullable(),
      baselineMedianMinutes: z.number().nullable(),
      debtMinutes7d: z.number().nullable(),
    }),
  })
  .passthrough();

const loadMetricsSchema = z
  .object({
    acwr: z.object({
      ratio: z.number().nullable(),
    }),
  })
  .partial();

interface RecentDayRow {
  date: string;
  hrvDeltaPercent: number | null;
  isHardDay: boolean;
}

async function loadAnalyticsSnapshots(
  db: Db,
  userId: string,
  fromDate: string,
  toDate: string,
): Promise<Array<{ date: string; metrics: unknown }>> {
  const rows = await db
    .select({ date: analyticsSnapshots.date, metrics: analyticsSnapshots.metrics })
    .from(analyticsSnapshots)
    .where(
      and(
        eq(analyticsSnapshots.userId, userId),
        eq(analyticsSnapshots.windowDays, RECOVERY_WINDOW_DAYS),
        gte(analyticsSnapshots.date, fromDate),
        lte(analyticsSnapshots.date, toDate),
      ),
    )
    .orderBy(desc(analyticsSnapshots.date));
  return rows;
}

async function loadActivitiesForRange(
  db: Db,
  userId: string,
  fromUtc: Date,
  toUtcExclusive: Date,
): Promise<ActivityRow[]> {
  // Per post-impl MUST-FIX: half-open SQL bounds, not a JS filter (avoids
  // overfetching unbounded rows just to discard them client-side).
  return db
    .select({
      startedAt: activitiesTable.startedAt,
      type: activitiesTable.type,
      trainingLoad: activitiesTable.trainingLoad,
      distanceMeters: activitiesTable.distanceMeters,
      durationSeconds: activitiesTable.durationSeconds,
      aerobicTrainingEffect: activitiesTable.aerobicTrainingEffect,
      avgPaceSecPerKm: activitiesTable.avgPaceSecPerKm,
      avgHr: activitiesTable.avgHr,
    })
    .from(activitiesTable)
    .where(
      and(
        eq(activitiesTable.userId, userId),
        gte(activitiesTable.startedAt, fromUtc),
        lt(activitiesTable.startedAt, toUtcExclusive),
      ),
    );
}

async function loadCheckin(
  db: Db,
  userId: string,
  date: string,
): Promise<{
  fatigue: number | null;
  soreness: number | null;
  motivation: number | null;
  mood: number | null;
  illnessSymptoms: boolean | null;
  painScore: number | null;
} | null> {
  const rows = await db
    .select({
      fatigue: dailyCheckins.fatigue,
      soreness: dailyCheckins.soreness,
      motivation: dailyCheckins.motivation,
      mood: dailyCheckins.mood,
      illnessSymptoms: dailyCheckins.illnessSymptoms,
      painScore: dailyCheckins.painScore,
    })
    .from(dailyCheckins)
    .where(and(eq(dailyCheckins.userId, userId), eq(dailyCheckins.date, date)))
    .limit(1);
  return rows[0] ?? null;
}

function parseRecoveryMetrics(metrics: unknown): {
  hrv: { deltaPercent: number | null };
  rhr: { deltaPercent: number | null };
  sleep: { debtMinutes: number | null };
  acwr: number | null;
} | null {
  const result = recoveryMetricsSchema.safeParse(metrics);
  if (!result.success) return null;
  const m = result.data;
  const loadResult = loadMetricsSchema.safeParse((metrics as { load?: unknown }).load);
  const acwr = loadResult.success ? loadResult.data.acwr?.ratio ?? null : null;
  return {
    hrv: { deltaPercent: m.hrv.deltaPercent },
    rhr: { deltaPercent: m.rhr.deltaPercent },
    sleep: { debtMinutes: m.sleep.debtMinutes7d },
    acwr,
  };
}

export interface RecommendationSnapshot {
  userId: string;
  /** Date computed on. */
  date: string;
  /** Date the recommendation is for. */
  targetDate: string;
  readinessScore: number;
  readinessZone: "prime" | "good" | "caution" | "recovery" | "red_flag";
  decision: RecommendationDecision;
}

/**
 * Compute the deterministic recommendation for `today` (athlete-local) and
 * return the persisted-shape snapshot. Pure DB read + pure compute; no AI.
 */
export async function computeRecommendationSnapshot(
  db: Db,
  userId: string,
  now: Date,
  tz: string | null | undefined,
): Promise<RecommendationSnapshot> {
  const today = resolveToday(now, tz);
  const sevenDaysAgo = localMidnightDaysBefore(today, HISTORY_DAYS - 1);
  const tomorrow = localMidnightDaysBefore(today, -1);
  const toLocal = today.localDate;
  const fromLocal = isoFromUtc(sevenDaysAgo, today.tz);

  // 1. Read analytics snapshots for the last 7 days (today + 6 prior).
  const snapshots = await loadAnalyticsSnapshots(db, userId, fromLocal, toLocal);
  const todaySnap = snapshots.find((s) => s.date === toLocal);
  const todayMetrics = todaySnap ? parseRecoveryMetrics(todaySnap.metrics) : null;

  // 2. Read activities for the last 7 days.
  const activityRows = await loadActivitiesForRange(db, userId, sevenDaysAgo, tomorrow);
  const series = dailyTrainingSeries(activityRows, today, HISTORY_DAYS);
  const spacing = hardDaySpacing(series);
  const yesterdayPoint = series[series.length - 2]; // today is last index
  const yesterdayWasLongRun = yesterdayPoint
    ? yesterdayPoint.distanceMeters >= LONG_RUN_DISTANCE_M
    : false;
  const hardDayCountIn7d = series.filter((p) => p.isHardDay).length;

  // 3. Build recentDays (excluding today): each prior snapshot + isHardDay
  // flag. Per post-impl SHOULD-FIX #2: explicit descending order so
  // `recentDays[0]` is the NEWEST prior snapshot — normally yesterday, but
  // technically "newest of any prior days that have an analytics snapshot".
  // Phase 6.2's ingest hook keeps analytics snapshots fresh on every sync,
  // so yesterday's snapshot is present in steady state. If a day's
  // snapshot is missing, the `previous_day_hard_no_recovery` blocker may
  // skip that day; the data-quality blocker still fires when overall
  // coverage is too thin.
  const recentDays: RecentDayRow[] = [];
  for (const s of snapshots) {
    if (s.date === toLocal) continue;
    const parsed = parseRecoveryMetrics(s.metrics);
    const dayPoint = series.find((p) => p.date === s.date);
    recentDays.push({
      date: s.date,
      hrvDeltaPercent: parsed?.hrv.deltaPercent ?? null,
      isHardDay: dayPoint?.isHardDay ?? false,
    });
  }
  recentDays.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  // 4. Read today's check-in.
  const checkin = await loadCheckin(db, userId, toLocal);

  // 5. Build readiness inputs.
  const readinessInputs: ReadinessInputs = {
    hrv: { deltaPercent: todayMetrics?.hrv.deltaPercent ?? null },
    rhr: { deltaPercent: todayMetrics?.rhr.deltaPercent ?? null },
    sleep: { debtMinutes: todayMetrics?.sleep.debtMinutes ?? null },
    acwr: todayMetrics?.acwr ?? null,
    hardDayCountIn7d,
    checkin: checkin
      ? {
        fatigue: checkin.fatigue,
        soreness: checkin.soreness,
        motivation: checkin.motivation,
        mood: checkin.mood,
      }
      : null,
    stressScore: null, // not yet wired into analytics_snapshots — Phase 7.4
  };

  const readiness = computeReadiness(readinessInputs);
  const blockerInputs: BlockerInputs = {
    readiness: readinessInputs,
    readinessResult: readiness,
    recentDays,
    checkinFlags: checkin
      ? {
        illnessSymptoms: checkin.illnessSymptoms ?? null,
        painScore: checkin.painScore ?? null,
      }
      : null,
  };
  const blockers = evaluateBlockers(blockerInputs);

  const decision = buildRecommendation({
    readiness,
    blockers,
    daysSinceLastHardDay: spacing.daysSinceLastHardDay,
    yesterdayWasLongRun,
  });

  return {
    userId,
    date: toLocal,
    targetDate: toLocal,
    readinessScore: Math.round(readiness.score),
    // ReadinessZone union exactly matches the DB CHECK constraint.
    readinessZone: readiness.zone,
    decision,
  };
}

function isoFromUtc(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Idempotent upsert: one row per `(user_id, target_date)`.
 */
export async function upsertRecommendation(db: Db, snap: RecommendationSnapshot): Promise<void> {
  const now = new Date();
  await db
    .insert(recommendations)
    .values({
      userId: snap.userId,
      date: snap.date,
      targetDate: snap.targetDate,
      readinessScore: snap.readinessScore,
      readinessZone: snap.readinessZone,
      recommendationType: snap.decision.type,
      sessionTitle: snap.decision.sessionTitle,
      sessionDetails: snap.decision.sessionDetails,
      riskLevel: snap.decision.riskLevel,
      confidence: snap.decision.confidence,
      deterministicReasons: snap.decision.deterministicReasons,
      positiveSignals: snap.decision.positiveSignals,
      cautionSignals: snap.decision.cautionSignals,
      dataQualityWarnings: snap.decision.dataQualityWarnings,
    })
    .onConflictDoUpdate({
      target: [recommendations.userId, recommendations.targetDate],
      set: {
        date: snap.date,
        readinessScore: snap.readinessScore,
        readinessZone: snap.readinessZone,
        recommendationType: snap.decision.type,
        sessionTitle: snap.decision.sessionTitle,
        sessionDetails: snap.decision.sessionDetails,
        riskLevel: snap.decision.riskLevel,
        confidence: snap.decision.confidence,
        deterministicReasons: snap.decision.deterministicReasons,
        positiveSignals: snap.decision.positiveSignals,
        cautionSignals: snap.decision.cautionSignals,
        dataQualityWarnings: snap.decision.dataQualityWarnings,
        updatedAt: now,
      },
    });
}

/**
 * End-to-end: compute + persist. Returns the snapshot so the caller can
 * render it without a second DB read.
 */
export async function computeAndPersistRecommendation(
  db: Db,
  userId: string,
  now: Date,
  tz: string | null | undefined,
): Promise<RecommendationSnapshot> {
  const snap = await computeRecommendationSnapshot(db, userId, now, tz);
  await upsertRecommendation(db, snap);
  return snap;
}
