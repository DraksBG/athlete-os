// Phase 6.0 — Recovery analytics. Pure functions over typed row arrays;
// no DB access here. Per pre-Phase-6 design review:
//   - HRV/RHR baselines = 28-day rolling MEDIAN (NOT mean — robust to a
//     single bad-night outlier).
//   - Both report `n_observations` so downstream code can flag low confidence
//     when fewer than 14 days have data.
//   - Sleep debt is signed minutes vs the user's own 28-day median (B from
//     question 4); negative = surplus, positive = deficit.

export interface DailyMetricRow {
  /** YYYY-MM-DD calendar date (athlete-local). */
  date: string;
  /** May be null when the metric wasn't recorded that day. */
  value: number | null;
}

export interface BaselineResult {
  /** 28-day rolling median of non-null values. Null if no observations. */
  medianValue: number | null;
  /** Number of non-null days in the input window. */
  nObservations: number;
  /** True when nObservations < 14 (too few days for stable inference). */
  lowConfidence: boolean;
}

const MIN_CONFIDENCE_OBSERVATIONS = 14;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

/**
 * Compute a baseline from a window of daily values.
 *
 * @param rows - daily rows for the window. Pass exactly the days you want
 *   considered (typically 28 most recent including today). Order doesn't
 *   matter; nulls and "today" are both kept — caller decides whether to
 *   exclude today.
 */
export function computeBaseline(rows: readonly DailyMetricRow[]): BaselineResult {
  const observed: number[] = [];
  for (const r of rows) if (r.value !== null) observed.push(r.value);
  return {
    medianValue: median(observed),
    nObservations: observed.length,
    lowConfidence: observed.length < MIN_CONFIDENCE_OBSERVATIONS,
  };
}

export interface DeviationResult {
  /** The metric's value on the snapshot date (most recent). Null if missing. */
  todayValue: number | null;
  /** Baseline at the snapshot date. */
  baseline: BaselineResult;
  /** today - baseline. Null if either side is null. Sign is meaningful. */
  deltaAbsolute: number | null;
  /** (today - baseline) / baseline * 100. Null if baseline is null/0. */
  deltaPercent: number | null;
}

export function computeDeviation(
  todayValue: number | null,
  baseline: BaselineResult,
): DeviationResult {
  if (todayValue === null || baseline.medianValue === null) {
    return { todayValue, baseline, deltaAbsolute: null, deltaPercent: null };
  }
  const deltaAbsolute = todayValue - baseline.medianValue;
  const deltaPercent =
    baseline.medianValue === 0 ? null : (deltaAbsolute / baseline.medianValue) * 100;
  return { todayValue, baseline, deltaAbsolute, deltaPercent };
}

/**
 * Sleep debt vs the user's OWN 28-day median sleep duration.
 *
 * Per pre-Phase-6 design review item #4: avoid a fake universal target.
 * Per post-Phase-6 design review MUST-FIX #2: SCALE the observed shortfall to a
 * 7-day equivalent. Otherwise a user who skips the watch on 2 of 7 nights
 * looks like they slept BETTER than reality (only 5/7 of the deficit lands).
 *
 * Convention: positive = deficit (slept less than baseline);
 * negative = surplus. `null` when the 28-day baseline cannot be established.
 */
export interface SleepDebtResult {
  baselineMedianMinutes: number | null;
  /** Days in the last 7 that had a non-null sleep duration. */
  recentNObservations: number;
  /** Days in the 28-day window that had a non-null sleep duration. */
  baselineNObservations: number;
  /**
   * Signed minutes, scaled to a 7-day equivalent so missing-wear coverage
   * doesn't artificially deflate the metric. null when no baseline.
   */
  debtMinutes: number | null;
  lowConfidence: boolean;
}

const SLEEP_DEBT_RECENT_DAYS = 7;

export function computeSleepDebt(
  recent7: readonly DailyMetricRow[],
  window28: readonly DailyMetricRow[],
): SleepDebtResult {
  const baseline = computeBaseline(window28);
  const recentObservations = recent7.filter((r) => r.value !== null);
  if (baseline.medianValue === null) {
    return {
      baselineMedianMinutes: null,
      recentNObservations: recentObservations.length,
      baselineNObservations: baseline.nObservations,
      debtMinutes: null,
      lowConfidence: true,
    };
  }
  if (recentObservations.length === 0) {
    return {
      baselineMedianMinutes: baseline.medianValue,
      recentNObservations: 0,
      baselineNObservations: baseline.nObservations,
      debtMinutes: 0,
      lowConfidence: true,
    };
  }
  let observedDebt = 0;
  for (const r of recentObservations) {
    observedDebt += baseline.medianValue - (r.value as number);
  }
  // Scale partial-coverage observations up to the full 7-day equivalent.
  const scaledDebt = observedDebt * (SLEEP_DEBT_RECENT_DAYS / recentObservations.length);
  return {
    baselineMedianMinutes: baseline.medianValue,
    recentNObservations: recentObservations.length,
    baselineNObservations: baseline.nObservations,
    debtMinutes: Math.round(scaledDebt),
    lowConfidence:
      baseline.nObservations < MIN_CONFIDENCE_OBSERVATIONS ||
      recentObservations.length < SLEEP_DEBT_RECENT_DAYS,
  };
}

