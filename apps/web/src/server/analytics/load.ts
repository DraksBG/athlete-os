// Phase 6.1 — Load analytics. Pure functions over typed activity-row arrays;
// no DB access here. Per pre-Phase-6.1 design review:
//   - daily series is ZERO-FILLED across the full window (NOT just observed
//     days) so ACWR / weekly volume divide by window length, not coverage.
//   - hard-day predicate: `aerobic_training_effect ≥ 4 OR training_load ≥ 75`.
//   - athlete tz binning (ResolvedToday); per-activity tz is metadata only.

import { localMidnightDaysBefore, type ResolvedToday } from "../dashboard/today";

export interface ActivityRow {
  startedAt: Date;
  type: string | null;
  trainingLoad: number | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
  aerobicTrainingEffect: number | null;
  avgPaceSecPerKm: number | null;
  avgHr: number | null;
}

export interface DailyTrainingPoint {
  /** YYYY-MM-DD athlete-local calendar date. */
  date: string;
  /** Sum of training_load across activities that day. Null TLs counted as 0. */
  load: number;
  /** Sum of distance_meters across activities that day. */
  distanceMeters: number;
  activityCount: number;
  /** Any activity that day with TE ≥ 4 OR TL ≥ 75. */
  isHardDay: boolean;
}

const HARD_TE_THRESHOLD = 4;
const HARD_LOAD_THRESHOLD = 75;

function isHardActivity(a: ActivityRow): boolean {
  return (a.aerobicTrainingEffect ?? 0) >= HARD_TE_THRESHOLD ||
    (a.trainingLoad ?? 0) >= HARD_LOAD_THRESHOLD;
}

function localDateOf(today: ResolvedToday, daysBack: number): string {
  // Compute the YYYY-MM-DD of (today - daysBack) days using calendar arithmetic
  // — DO NOT subtract `daysBack * 86400000` from the UTC instant (DST-unsafe).
  const [yStr, mStr, dStr] = today.localDate.split("-");
  const utcAnchor = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) - daysBack);
  const d = new Date(utcAnchor);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Build a zero-filled per-day series of length `windowDays` ending today
 * (athlete-local). Each point binds activities whose `startedAt` falls into
 * `[localMidnight(d), localMidnight(d+1))`.
 */
export function dailyTrainingSeries(
  activities: readonly ActivityRow[],
  today: ResolvedToday,
  windowDays: number,
): DailyTrainingPoint[] {
  const points: DailyTrainingPoint[] = [];
  const bucketStarts: number[] = []; // ms timestamps; aligned with points by index
  for (let daysBack = windowDays - 1; daysBack >= 0; daysBack--) {
    const startUtc = localMidnightDaysBefore(today, daysBack);
    bucketStarts.push(startUtc.getTime());
    points.push({
      date: localDateOf(today, daysBack),
      load: 0,
      distanceMeters: 0,
      activityCount: 0,
      isHardDay: false,
    });
  }
  // Upper bound of the LAST bucket = local-midnight of "tomorrow". We include
  // it as the implicit `bucketStarts[windowDays]` for binning.
  const upperUtc = localMidnightDaysBefore(today, -1).getTime();

  for (const a of activities) {
    const t = a.startedAt.getTime();
    if (t < bucketStarts[0]! || t >= upperUtc) continue;
    // Linear scan is fine for typical N (~28 activities/window).
    for (let i = points.length - 1; i >= 0; i--) {
      if (t >= bucketStarts[i]!) {
        const p = points[i]!;
        p.load += a.trainingLoad ?? 0;
        p.distanceMeters += a.distanceMeters ?? 0;
        p.activityCount += 1;
        if (isHardActivity(a)) p.isHardDay = true;
        break;
      }
    }
  }
  return points;
}

export function windowedLoadSum(series: readonly DailyTrainingPoint[], lastNDays: number): number {
  const start = Math.max(0, series.length - lastNDays);
  let sum = 0;
  for (let i = start; i < series.length; i++) sum += series[i]!.load;
  return sum;
}

export interface AcwrResult {
  acute7d: number;
  chronic28d: number;
  /** acute / chronic. Null when chronic == 0 (divide-by-zero guard). */
  ratio: number | null;
}

export function acwr(series28: readonly DailyTrainingPoint[]): AcwrResult {
  const acute7d = windowedLoadSum(series28, 7) / 7;
  const chronic28d = windowedLoadSum(series28, 28) / 28;
  const ratio = chronic28d > 0 ? acute7d / chronic28d : null;
  return { acute7d, chronic28d, ratio };
}

export interface WeeklyVolumeChangeResult {
  thisWeekKm: number;
  lastWeekKm: number;
  deltaKm: number;
  /** (this - last) / last * 100. Null when lastWeekKm == 0. */
  deltaPercent: number | null;
}

export function weeklyVolumeChange(series: readonly DailyTrainingPoint[]): WeeklyVolumeChangeResult {
  // Uses the LAST 14 days of `series` (any length): last 7 = thisWeek,
  // prior 7 = lastWeek. Series shorter than 14 days yields partial coverage —
  // zero-fill makes "missing" = 0 km, which is correct.
  const len = series.length;
  let thisWeekM = 0;
  let lastWeekM = 0;
  for (let i = 0; i < len; i++) {
    const fromEnd = len - 1 - i;
    if (fromEnd < 7) thisWeekM += series[i]!.distanceMeters;
    else if (fromEnd < 14) lastWeekM += series[i]!.distanceMeters;
  }
  const thisWeekKm = thisWeekM / 1000;
  const lastWeekKm = lastWeekM / 1000;
  const deltaKm = thisWeekKm - lastWeekKm;
  const deltaPercent = lastWeekKm > 0 ? (deltaKm / lastWeekKm) * 100 : null;
  return { thisWeekKm, lastWeekKm, deltaKm, deltaPercent };
}

export interface HardDaySpacingResult {
  /** 0 = today is itself hard. Null = no hard day inside the lookback window. */
  daysSinceLastHardDay: number | null;
  hardDayCountIn28d: number;
  /** Surfaced so consumers don't read `null` as "no hard day ever". */
  hardDayLookbackDays: number;
}

export function hardDaySpacing(series28: readonly DailyTrainingPoint[]): HardDaySpacingResult {
  const lookback = series28.length;
  let daysSinceLastHardDay: number | null = null;
  let hardDayCountIn28d = 0;
  for (let i = 0; i < lookback; i++) {
    const p = series28[i]!;
    if (p.isHardDay) {
      hardDayCountIn28d += 1;
      // (lookback - 1 - i) = days back from "today" (the LAST point).
      daysSinceLastHardDay = lookback - 1 - i;
    }
  }
  return { daysSinceLastHardDay, hardDayCountIn28d, hardDayLookbackDays: lookback };
}
