// Read-side dashboard composer for Phase 5.
//
// Reads canonical tables (`activities`, `daily_health_summaries`,
// `garmin_sync_runs`) and assembles a typed `DashboardSnapshot` for the
// Today page to render. No analytics computation lives here — that is
// Phase 6's job. We deliberately do NOT compute baselines (RHR, HRV)
// or rolling metrics here, per pre-Phase-5 design review item #1.
//
// Freshness is derived from the per-source-group provenance columns
// (`*_from_fetched_at`) written during Phase-3 normalization, NOT from
// `daily_health_summaries.date`. Per pre-Phase-5 design review item #3:
// `date` is the calendar day; `*_from_fetched_at` is when Garmin
// returned it — that is the gate the dashboard wants.

import { and, desc, eq, gte, isNotNull, lt } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import {
  activities,
  dailyHealthSummaries,
  garminSyncRuns,
} from "@/server/db/schema";

import {
  getOrComputeRecommendation,
  type RecommendationView,
} from "@/server/recommendation/reader";

import {
  getRecoveryAnalyticsForToday,
  type RecoveryAnalyticsSummary,
} from "./recovery-analytics";
import { localMidnightDaysBefore, resolveToday } from "./today";

export interface DashboardSnapshot {
  todayLocal: string;
  tz: string;
  latestActivity: ActivitySummary | null;
  weekVolume: WeekVolume;
  latestSleep: SleepSummary | null;
  latestHrv: HrvSummary | null;
  latestRhr: RhrSummary | null;
  latestSync: SyncSummary | null;
  /** Phase 6.3 — analytics-driven recovery view (HRV/RHR/sleep deviation +
   *  baseline). Falls back to null when no analytics_snapshots row exists. */
  recoveryAnalytics: RecoveryAnalyticsSummary | null;
  /** Phase 7.4 — today's deterministic recommendation (read-or-compute). */
  recommendation: RecommendationView | null;
}

export interface ActivitySummary {
  id: string;
  type: string;
  title: string | null;
  startedAt: Date;
  durationSeconds: number | null;
  distanceMeters: number | null;
  avgHr: number | null;
  trainingLoad: number | null;
}

export interface WeekVolume {
  windowStart: Date;
  windowEnd: Date;
  count: number;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  runningCount: number;
  runningDistanceMeters: number;
  runningDurationSeconds: number;
}

export interface SleepSummary {
  forDate: string;
  fetchedAt: Date | null;
  durationMinutes: number;
  score: number | null;
  deepMinutes: number | null;
  lightMinutes: number | null;
  remMinutes: number | null;
  awakeMinutes: number | null;
}

export interface HrvSummary {
  forDate: string;
  fetchedAt: Date | null;
  avgMs: number;
  sevenDayAvgMs: number | null;
  baselineLowMs: number | null;
  baselineHighMs: number | null;
  status: string | null;
}

export interface RhrSummary {
  forDate: string;
  fetchedAt: Date | null;
  bpm: number;
}

export interface SyncSummary {
  source: string;
  syncType: string;
  status: string;
  startedAt: Date;
  completedAt: Date | null;
  itemCountTotal: number;
  errorCount: number;
  warningCount: number;
}

// Garmin's activityType.typeKey covers run, trail_running, treadmill_running,
// virtual_run, indoor_track, etc. Match permissively but conservatively
// (the substring "turn" elsewhere in a future type name should not match).
export function isRunningType(type: string): boolean {
  return /run/i.test(type) && !/turn/i.test(type);
}

export async function getLatestActivity(
  db: Db,
  userId: string,
): Promise<ActivitySummary | null> {
  const rows = await db
    .select({
      id: activities.id,
      type: activities.type,
      title: activities.title,
      startedAt: activities.startedAt,
      durationSeconds: activities.durationSeconds,
      distanceMeters: activities.distanceMeters,
      avgHr: activities.avgHr,
      trainingLoad: activities.trainingLoad,
    })
    .from(activities)
    .where(eq(activities.userId, userId))
    .orderBy(desc(activities.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function getWeekVolume(
  db: Db,
  userId: string,
  windowStart: Date,
  windowEnd: Date,
): Promise<WeekVolume> {
  // Half-open [windowStart, windowEnd). Per pre-impl design review #2.
  // postgres-js w/ prepare:false can't bind native Date in raw sql templates
  // (project_drizzle_postgres_date_binding memory) — drizzle's typed gte/lt
  // operators serialize correctly because the column type is timestamptz.
  const rows = await db
    .select({
      id: activities.id,
      type: activities.type,
      distanceMeters: activities.distanceMeters,
      durationSeconds: activities.durationSeconds,
    })
    .from(activities)
    .where(
      and(
        eq(activities.userId, userId),
        gte(activities.startedAt, windowStart),
        lt(activities.startedAt, windowEnd),
      ),
    );

  let totalDistanceMeters = 0;
  let totalDurationSeconds = 0;
  let runningCount = 0;
  let runningDistanceMeters = 0;
  let runningDurationSeconds = 0;
  for (const r of rows) {
    totalDistanceMeters += r.distanceMeters ?? 0;
    totalDurationSeconds += r.durationSeconds ?? 0;
    if (isRunningType(r.type)) {
      runningCount += 1;
      runningDistanceMeters += r.distanceMeters ?? 0;
      runningDurationSeconds += r.durationSeconds ?? 0;
    }
  }
  return {
    windowStart,
    windowEnd,
    count: rows.length,
    totalDistanceMeters,
    totalDurationSeconds,
    runningCount,
    runningDistanceMeters,
    runningDurationSeconds,
  };
}

export async function getLatestSleep(
  db: Db,
  userId: string,
): Promise<SleepSummary | null> {
  // "Latest with the metric non-null", not just latest row — a freshly
  // synced day may have summary fields filled but no sleep block yet.
  const rows = await db
    .select({
      forDate: dailyHealthSummaries.date,
      fetchedAt: dailyHealthSummaries.sleepFromFetchedAt,
      durationMinutes: dailyHealthSummaries.sleepDurationMinutes,
      score: dailyHealthSummaries.sleepScore,
      deepMinutes: dailyHealthSummaries.deepSleepMinutes,
      lightMinutes: dailyHealthSummaries.lightSleepMinutes,
      remMinutes: dailyHealthSummaries.remSleepMinutes,
      awakeMinutes: dailyHealthSummaries.awakeMinutes,
    })
    .from(dailyHealthSummaries)
    .where(
      and(
        eq(dailyHealthSummaries.userId, userId),
        isNotNull(dailyHealthSummaries.sleepDurationMinutes),
      ),
    )
    .orderBy(desc(dailyHealthSummaries.date))
    .limit(1);
  const r = rows[0];
  if (!r || r.durationMinutes === null) return null;
  return {
    forDate: r.forDate,
    fetchedAt: r.fetchedAt,
    durationMinutes: r.durationMinutes,
    score: r.score,
    deepMinutes: r.deepMinutes,
    lightMinutes: r.lightMinutes,
    remMinutes: r.remMinutes,
    awakeMinutes: r.awakeMinutes,
  };
}

export async function getLatestHrv(
  db: Db,
  userId: string,
): Promise<HrvSummary | null> {
  const rows = await db
    .select({
      forDate: dailyHealthSummaries.date,
      fetchedAt: dailyHealthSummaries.hrvFromFetchedAt,
      avgMs: dailyHealthSummaries.hrvAvg,
      sevenDayAvgMs: dailyHealthSummaries.hrv7dAvg,
      baselineLowMs: dailyHealthSummaries.hrvBaselineLow,
      baselineHighMs: dailyHealthSummaries.hrvBaselineHigh,
      status: dailyHealthSummaries.hrvStatus,
    })
    .from(dailyHealthSummaries)
    .where(
      and(
        eq(dailyHealthSummaries.userId, userId),
        isNotNull(dailyHealthSummaries.hrvAvg),
      ),
    )
    .orderBy(desc(dailyHealthSummaries.date))
    .limit(1);
  const r = rows[0];
  if (!r || r.avgMs === null) return null;
  return {
    forDate: r.forDate,
    fetchedAt: r.fetchedAt,
    avgMs: r.avgMs,
    sevenDayAvgMs: r.sevenDayAvgMs,
    baselineLowMs: r.baselineLowMs,
    baselineHighMs: r.baselineHighMs,
    status: r.status,
  };
}

export async function getLatestRhr(
  db: Db,
  userId: string,
): Promise<RhrSummary | null> {
  // Phase 5 ships display-only RHR. Phase 6 owns baselines / deltas.
  const rows = await db
    .select({
      forDate: dailyHealthSummaries.date,
      fetchedAt: dailyHealthSummaries.dailySummaryFromFetchedAt,
      bpm: dailyHealthSummaries.restingHr,
    })
    .from(dailyHealthSummaries)
    .where(
      and(
        eq(dailyHealthSummaries.userId, userId),
        isNotNull(dailyHealthSummaries.restingHr),
      ),
    )
    .orderBy(desc(dailyHealthSummaries.date))
    .limit(1);
  const r = rows[0];
  if (!r || r.bpm === null) return null;
  return { forDate: r.forDate, fetchedAt: r.fetchedAt, bpm: r.bpm };
}

export async function getLatestSync(
  db: Db,
  userId: string,
): Promise<SyncSummary | null> {
  const rows = await db
    .select()
    .from(garminSyncRuns)
    .where(eq(garminSyncRuns.userId, userId))
    .orderBy(desc(garminSyncRuns.startedAt))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  const counts = (r.itemCounts ?? {}) as Record<string, unknown>;
  let total = 0;
  for (const v of Object.values(counts)) if (typeof v === "number") total += v;
  const errors = Array.isArray(r.errors) ? r.errors.length : 0;
  const warnings = Array.isArray(r.warnings) ? r.warnings.length : 0;
  return {
    source: r.source,
    syncType: r.syncType,
    status: r.status,
    startedAt: r.startedAt,
    completedAt: r.completedAt,
    itemCountTotal: total,
    errorCount: errors,
    warningCount: warnings,
  };
}

export async function readDashboardForUser(
  db: Db,
  userId: string,
  now: Date,
  tz: string | null | undefined,
): Promise<DashboardSnapshot> {
  const today = resolveToday(now, tz);
  // Local-calendar arithmetic, NOT UTC-duration. See localMidnightDaysBefore.
  const windowStart = localMidnightDaysBefore(today, 6);
  const windowEnd = today.endOfTodayUtc;
  const [
    latestActivity,
    weekVolume,
    latestSleep,
    latestHrv,
    latestRhr,
    latestSync,
    recoveryAnalytics,
    recommendation,
  ] = await Promise.all([
    getLatestActivity(db, userId),
    getWeekVolume(db, userId, windowStart, windowEnd),
    getLatestSleep(db, userId),
    getLatestHrv(db, userId),
    getLatestRhr(db, userId),
    getLatestSync(db, userId),
    getRecoveryAnalyticsForToday(db, userId, today.localDate),
    getOrComputeRecommendation(db, userId, now, tz, today.localDate),
  ]);
  return {
    todayLocal: today.localDate,
    tz: today.tz,
    latestActivity,
    weekVolume,
    latestSleep,
    latestHrv,
    latestRhr,
    latestSync,
    recoveryAnalytics,
    recommendation,
  };
}

