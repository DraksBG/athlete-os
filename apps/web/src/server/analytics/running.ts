// Phase 6.1 — Running performance analytics. Pure function over typed
// activity rows. Per pre-Phase-6.1 design review:
//   - Run type allowlist (NOT `LIKE %run%`); adapter discipline.
//   - Output direction: meters per minute per bpm — HIGHER is better aerobic
//     fitness. Inverse of `secPerKmPerBpm` (which would be lower-is-better
//     and easy to misread on a dashboard).

import type { ActivityRow } from "./load";

export type { ActivityRow };

export const RUN_TYPE_ALLOWLIST = [
  "running",
  "treadmill_running",
  "trail_running",
  "track_running",
  "obstacle_run",
] as const;

const RUN_MIN_DURATION_SEC = 1200;
const RUN_MIN_DISTANCE_M = 3000;

function isQualifyingRun(a: ActivityRow): boolean {
  if (a.type === null || !RUN_TYPE_ALLOWLIST.includes(a.type as (typeof RUN_TYPE_ALLOWLIST)[number])) {
    return false;
  }
  const longEnough = (a.durationSeconds ?? 0) >= RUN_MIN_DURATION_SEC ||
    (a.distanceMeters ?? 0) >= RUN_MIN_DISTANCE_M;
  if (!longEnough) return false;
  if (a.avgPaceSecPerKm === null || a.avgPaceSecPerKm <= 0) return false;
  if (a.avgHr === null || a.avgHr <= 0) return false;
  return true;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

export interface PaceVsHrResult {
  /** Median meters-per-minute-per-bpm across qualifying runs. Higher = better. */
  medianMetersPerMinutePerBpm: number | null;
  nQualifyingRuns: number;
}

export function paceVsHr(activities: readonly ActivityRow[]): PaceVsHrResult {
  const ratios: number[] = [];
  for (const a of activities) {
    if (!isQualifyingRun(a)) continue;
    const metersPerMinute = 60_000 / (a.avgPaceSecPerKm as number);
    ratios.push(metersPerMinute / (a.avgHr as number));
  }
  return {
    medianMetersPerMinutePerBpm: median(ratios),
    nQualifyingRuns: ratios.length,
  };
}
