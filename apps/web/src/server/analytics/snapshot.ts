// Phase 6.0 — Snapshot orchestrator (recovery analytics).
// Phase 6.1 — Extended with load + running analytics (`metrics.version` 1→2).
//
// `computeDailyAnalyticsSnapshot` reads canonical rows for the 28-day window
// ending on `asOf`, runs the pure helpers (recovery + load + running), and
// returns a typed DailyAnalyticsSnapshot. `upsertSnapshot` writes one row per
// (user_id, date, window_days=28). Per pre-Phase-6 design review the jsonb
// shapes carry an explicit `version`; per pre-Phase-6.1 design review we read old
// version-1 rows as-is (overwritten on next ingest-triggered recompute in 6.2).

import { and, eq, gte, lt, lte } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import {
  activities as activitiesTable,
  analyticsSnapshots,
  dailyHealthSummaries,
} from "@/server/db/schema";

import {
  acwr,
  dailyTrainingSeries,
  hardDaySpacing,
  weeklyVolumeChange,
  type AcwrResult,
  type ActivityRow,
  type HardDaySpacingResult,
  type WeeklyVolumeChangeResult,
} from "./load";
import {
  computeBaseline,
  computeDeviation,
  computeSleepDebt,
  type DailyMetricRow,
} from "./recovery";
import { paceVsHr, type PaceVsHrResult } from "./running";
import {
  localMidnightDaysBefore,
  resolveToday,
  utcInstantForLocalMidnight,
} from "../dashboard/today";

import { buildWindow } from "./windows";

/** Resolve the UTC instant that lands at noon-local of the given calendar date in `tz`. */
function noonUtcForLocalDate(dateStr: string, tz: string | null | undefined): Date {
  const resolvedTz = tz && tz.trim() !== "" ? tz.trim() : "UTC";
  const [yStr, mStr, dStr] = dateStr.split("-");
  const midnight = utcInstantForLocalMidnight(
    Number(yStr),
    Number(mStr),
    Number(dStr),
    resolvedTz,
  );
  return new Date(midnight.getTime() + 12 * 60 * 60 * 1000);
}

const RECOVERY_WINDOW_DAYS = 28;
const RECENT_SLEEP_WINDOW_DAYS = 7;
const SCHEMA_VERSION = 2;
const LOAD_PARTIAL_DAY_CUTOFF_HOUR = 18;
const PACE_VS_HR_MIN_RUNS = 4;

export interface DailyAnalyticsSnapshot {
  userId: string;
  /** YYYY-MM-DD athlete-local "as-of" date. */
  date: string;
  windowDays: typeof RECOVERY_WINDOW_DAYS;
  metrics: AnalyticsMetrics;
  dataQuality: AnalyticsDataQuality;
}

/** @deprecated — use DailyAnalyticsSnapshot. Kept for one cycle for callers that still import the old name. */
export type RecoverySnapshot = DailyAnalyticsSnapshot;

export interface AnalyticsMetrics {
  version: typeof SCHEMA_VERSION;
  hrv: {
    todayMs: number | null;
    baselineMedianMs: number | null;
    deltaAbsoluteMs: number | null;
    deltaPercent: number | null;
  };
  rhr: {
    todayBpm: number | null;
    baselineMedianBpm: number | null;
    deltaAbsoluteBpm: number | null;
    deltaPercent: number | null;
  };
  sleep: {
    todayMinutes: number | null;
    baselineMedianMinutes: number | null;
    debtMinutes7d: number | null;
  };
  load: {
    daily7dLoad: number;
    daily14dLoad: number;
    daily28dLoad: number;
    acwr: AcwrResult;
    weeklyVolumeChange: WeeklyVolumeChangeResult;
    hardDaySpacing: HardDaySpacingResult;
  };
  running: {
    paceVsHr: PaceVsHrResult;
  };
}

export interface AnalyticsDataQuality {
  sourceWindowDays: number;
  hrv: { nObservations: number; lowConfidence: boolean };
  rhr: { nObservations: number; lowConfidence: boolean };
  sleep: {
    baselineNObservations: number;
    recentNObservations: number;
    lowConfidence: boolean;
  };
  load: { nActivitiesIn28d: number; lowConfidence: boolean };
  running: { nQualifyingRuns: number; lowConfidence: boolean };
  /** Stable machine-readable flag strings (snake_case). */
  flags: string[];
}

interface DailyHealthRow {
  date: string;
  hrvAvg: number | null;
  restingHr: number | null;
  sleepDurationMinutes: number | null;
}

async function loadDailyRows(
  db: Db,
  userId: string,
  fromDate: string,
  toDate: string,
): Promise<DailyHealthRow[]> {
  const rows = await db
    .select({
      date: dailyHealthSummaries.date,
      hrvAvg: dailyHealthSummaries.hrvAvg,
      restingHr: dailyHealthSummaries.restingHr,
      sleepDurationMinutes: dailyHealthSummaries.sleepDurationMinutes,
    })
    .from(dailyHealthSummaries)
    .where(
      and(
        eq(dailyHealthSummaries.userId, userId),
        gte(dailyHealthSummaries.date, fromDate),
        lte(dailyHealthSummaries.date, toDate),
      ),
    );
  return rows;
}

async function loadActivityRows(
  db: Db,
  userId: string,
  fromUtc: Date,
  toUtcExclusive: Date,
): Promise<ActivityRow[]> {
  const rows = await db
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
  return rows;
}

function pickToday<T>(rows: DailyHealthRow[], today: string, get: (r: DailyHealthRow) => T): T | null {
  const r = rows.find((x) => x.date === today);
  if (!r) return null;
  return get(r);
}

function asMetricRows(rows: DailyHealthRow[], get: (r: DailyHealthRow) => number | null): DailyMetricRow[] {
  return rows.map((r) => ({ date: r.date, value: get(r) }));
}

function localHourAt(now: Date, tz: string): number {
  // hour12:false can return "24" at midnight on some locale/tz combos.
  // Normalize to 0 (matches existing pattern in dashboard/today.ts).
  const raw = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    hour: "2-digit",
    hour12: false,
  }).format(now);
  return raw === "24" ? 0 : Number(raw);
}

export async function computeDailyAnalyticsSnapshot(
  db: Db,
  userId: string,
  now: Date,
  tz: string | null | undefined,
): Promise<DailyAnalyticsSnapshot> {
  const today = resolveToday(now, tz);
  const window = buildWindow(now, tz, RECOVERY_WINDOW_DAYS);
  const recentWindow = buildWindow(now, tz, RECENT_SLEEP_WINDOW_DAYS);
  const allRows = await loadDailyRows(db, userId, window.fromDate, window.toDate);
  const recentRows = allRows.filter((r) => r.date >= recentWindow.fromDate);

  // Per post-Phase-6.0 design review: exclude today from HRV/RHR baselines.
  const priorRows = allRows.filter((r) => r.date !== window.toDate);
  const hrvBaseline = computeBaseline(asMetricRows(priorRows, (r) => r.hrvAvg));
  const rhrBaseline = computeBaseline(asMetricRows(priorRows, (r) => r.restingHr));
  const sleepRows28 = asMetricRows(allRows, (r) => r.sleepDurationMinutes);
  const sleepRows7 = asMetricRows(recentRows, (r) => r.sleepDurationMinutes);

  const hrvToday = pickToday(allRows, window.toDate, (r) => r.hrvAvg);
  const rhrToday = pickToday(allRows, window.toDate, (r) => r.restingHr);
  const sleepToday = pickToday(allRows, window.toDate, (r) => r.sleepDurationMinutes);
  const hrvDev = computeDeviation(hrvToday, hrvBaseline);
  const rhrDev = computeDeviation(rhrToday, rhrBaseline);
  const sleepDebt = computeSleepDebt(sleepRows7, sleepRows28);

  // Load activities for the 28-day athlete-local window via half-open UTC bounds.
  const fromUtc = localMidnightDaysBefore(today, RECOVERY_WINDOW_DAYS - 1);
  const toUtcExclusive = localMidnightDaysBefore(today, -1);
  const activityRows = await loadActivityRows(db, userId, fromUtc, toUtcExclusive);
  const series28 = dailyTrainingSeries(activityRows, today, RECOVERY_WINDOW_DAYS);
  const acwrResult = acwr(series28);
  const weeklyVolume = weeklyVolumeChange(series28);
  const spacing = hardDaySpacing(series28);
  const series7Sum = sum7(series28);
  const series14Sum = sum14(series28);
  const series28Sum = sum28(series28);
  const running = paceVsHr(activityRows);

  const flags: string[] = [];
  if (hrvBaseline.lowConfidence) flags.push("hrv_baseline_low_confidence");
  if (rhrBaseline.lowConfidence) flags.push("rhr_baseline_low_confidence");
  if (sleepDebt.lowConfidence) flags.push("sleep_debt_low_confidence");
  if (hrvToday === null) flags.push("hrv_missing_today");
  if (rhrToday === null) flags.push("rhr_missing_today");
  if (sleepToday === null) flags.push("sleep_missing_today");

  const nActivitiesIn28d = activityRows.length;
  const hasAnyTL = activityRows.some((a) => a.trainingLoad !== null);
  if (nActivitiesIn28d === 0) flags.push("load_no_activities_28d");
  else if (!hasAnyTL) flags.push("load_no_training_load_28d");
  if (
    today.localDate === window.toDate &&
    localHourAt(now, today.tz) < LOAD_PARTIAL_DAY_CUTOFF_HOUR
  ) {
    flags.push("load_today_partial");
  }

  if (running.nQualifyingRuns < PACE_VS_HR_MIN_RUNS) {
    flags.push("pace_vs_hr_low_confidence");
  }

  return {
    userId,
    date: window.toDate,
    windowDays: RECOVERY_WINDOW_DAYS,
    metrics: {
      version: SCHEMA_VERSION,
      hrv: {
        todayMs: hrvToday,
        baselineMedianMs: hrvBaseline.medianValue,
        deltaAbsoluteMs: hrvDev.deltaAbsolute,
        deltaPercent: hrvDev.deltaPercent,
      },
      rhr: {
        todayBpm: rhrToday,
        baselineMedianBpm: rhrBaseline.medianValue,
        deltaAbsoluteBpm: rhrDev.deltaAbsolute,
        deltaPercent: rhrDev.deltaPercent,
      },
      sleep: {
        todayMinutes: sleepToday,
        baselineMedianMinutes: sleepDebt.baselineMedianMinutes,
        debtMinutes7d: sleepDebt.debtMinutes,
      },
      load: {
        daily7dLoad: series7Sum,
        daily14dLoad: series14Sum,
        daily28dLoad: series28Sum,
        acwr: acwrResult,
        weeklyVolumeChange: weeklyVolume,
        hardDaySpacing: spacing,
      },
      running: { paceVsHr: running },
    },
    dataQuality: {
      sourceWindowDays: RECOVERY_WINDOW_DAYS,
      hrv: { nObservations: hrvBaseline.nObservations, lowConfidence: hrvBaseline.lowConfidence },
      rhr: { nObservations: rhrBaseline.nObservations, lowConfidence: rhrBaseline.lowConfidence },
      sleep: {
        baselineNObservations: sleepDebt.baselineNObservations,
        recentNObservations: sleepDebt.recentNObservations,
        lowConfidence: sleepDebt.lowConfidence,
      },
      load: {
        nActivitiesIn28d,
        lowConfidence: nActivitiesIn28d === 0 || !hasAnyTL,
      },
      running: {
        nQualifyingRuns: running.nQualifyingRuns,
        lowConfidence: running.nQualifyingRuns < PACE_VS_HR_MIN_RUNS,
      },
      flags,
    },
  };
}

/** @deprecated — use computeDailyAnalyticsSnapshot. */
export const computeRecoverySnapshot = computeDailyAnalyticsSnapshot;

function sum7(s: ReadonlyArray<{ load: number }>): number {
  return sumLastN(s, 7);
}
function sum14(s: ReadonlyArray<{ load: number }>): number {
  return sumLastN(s, 14);
}
function sum28(s: ReadonlyArray<{ load: number }>): number {
  return sumLastN(s, 28);
}
function sumLastN(s: ReadonlyArray<{ load: number }>, n: number): number {
  const start = Math.max(0, s.length - n);
  let total = 0;
  for (let i = start; i < s.length; i++) total += s[i]!.load;
  return total;
}

export async function upsertSnapshot(db: Db, snap: DailyAnalyticsSnapshot): Promise<void> {
  const now = new Date();
  await db
    .insert(analyticsSnapshots)
    .values({
      userId: snap.userId,
      date: snap.date,
      windowDays: snap.windowDays,
      metrics: snap.metrics,
      dataQuality: snap.dataQuality,
    })
    .onConflictDoUpdate({
      target: [
        analyticsSnapshots.userId,
        analyticsSnapshots.date,
        analyticsSnapshots.windowDays,
      ],
      set: {
        metrics: snap.metrics,
        dataQuality: snap.dataQuality,
        updatedAt: now,
      },
    });
}

/**
 * Recompute snapshots for a contiguous date range. Per pre-Phase-6 design review
 * #9 this is the explicit callable; ingest wiring lands in 6.2.
 */
export async function recomputeRange(
  db: Db,
  userId: string,
  tz: string | null | undefined,
  dates: readonly string[],
): Promise<void> {
  for (const dateStr of dates) {
    const asOfUtc = noonUtcForLocalDate(dateStr, tz);
    const snap = await computeDailyAnalyticsSnapshot(db, userId, asOfUtc, tz);
    if (snap.date !== dateStr) {
      throw new Error(
        `recomputeRange: expected snapshot date ${dateStr} but got ${snap.date} (tz=${tz ?? "UTC"})`,
      );
    }
    await upsertSnapshot(db, snap);
  }
}
