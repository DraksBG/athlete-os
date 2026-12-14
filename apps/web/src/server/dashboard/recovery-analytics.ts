// Phase 6.3a — Reader for analytics_snapshots → display-ready recovery summary.
// Per pre-Phase-6.3 design review:
//   - Validate jsonb shape with Zod (untyped DB boundary).
//   - Support BOTH v1 (Phase 6.0) and v2 (Phase 6.1) rows — recovery shape is
//     identical. v1 just lacks load/running; that's fine for the recovery cards.
//   - Stale fallback returns the most-recent row but surfaces `isStale: true`
//     and `date` so cards render "as of YYYY-MM-DD", NOT "today".

import { and, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";

import type { Db } from "@/server/db/client";
import { analyticsSnapshots } from "@/server/db/schema";

const recoveryMetricsSchema = z.object({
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
});

const recoveryDataQualitySchema = z.object({
  hrv: z.object({ nObservations: z.number(), lowConfidence: z.boolean() }),
  rhr: z.object({ nObservations: z.number(), lowConfidence: z.boolean() }),
  sleep: z.object({
    baselineNObservations: z.number(),
    recentNObservations: z.number(),
    lowConfidence: z.boolean(),
  }),
  flags: z.array(z.string()),
});

export interface RecoveryMetricView {
  todayValue: number | null;
  baselineValue: number | null;
  deltaAbsolute: number | null;
  deltaPercent: number | null;
  nObservations: number;
  lowConfidence: boolean;
  missingToday: boolean;
}

export interface SleepRecoveryView {
  todayMinutes: number | null;
  baselineMinutes: number | null;
  /** Signed minutes; positive=deficit, negative=surplus. */
  debtMinutes7d: number | null;
  recentNObservations: number;
  lowConfidence: boolean;
  missingToday: boolean;
}

export interface RecoveryAnalyticsSummary {
  /** YYYY-MM-DD athlete-local date the snapshot describes. */
  date: string;
  /** True when no exact-match row for `todayLocal` was found and we fell back
   *  to the most-recent prior row. Cards must surface this; never call a stale
   *  reading "today". */
  isStale: boolean;
  hrv: RecoveryMetricView;
  rhr: RecoveryMetricView;
  sleep: SleepRecoveryView;
}

interface AnalyticsRow {
  date: string;
  metrics: unknown;
  dataQuality: unknown;
}

function buildSummary(row: AnalyticsRow, isStale: boolean, userId: string): RecoveryAnalyticsSummary | null {
  const metricsResult = recoveryMetricsSchema.safeParse(row.metrics);
  const dqResult = recoveryDataQualitySchema.safeParse(row.dataQuality);
  if (!metricsResult.success || !dqResult.success) {
    // Per post-Phase-6.3 SHOULD-FIX #1: surface validation failures via
    // structured log instead of silent empty state. Don't 500 the dashboard;
    // returning null keeps the cards in their "no data" state.
    // eslint-disable-next-line no-console
    console.error("[recovery-analytics] jsonb schema validation failed", {
      userId,
      date: row.date,
      metricsIssues: metricsResult.success ? null : metricsResult.error.issues,
      dataQualityIssues: dqResult.success ? null : dqResult.error.issues,
    });
    return null;
  }
  const m = metricsResult.data;
  const dq = dqResult.data;
  // Per post-Phase-6.3 SHOULD-FIX #4: derive `missingToday` from canonical
  // metric values, not flag strings. Flags remain supporting diagnostics.
  return {
    date: row.date,
    isStale,
    hrv: {
      todayValue: m.hrv.todayMs,
      baselineValue: m.hrv.baselineMedianMs,
      deltaAbsolute: m.hrv.deltaAbsoluteMs,
      deltaPercent: m.hrv.deltaPercent,
      nObservations: dq.hrv.nObservations,
      lowConfidence: dq.hrv.lowConfidence,
      missingToday: m.hrv.todayMs === null,
    },
    rhr: {
      todayValue: m.rhr.todayBpm,
      baselineValue: m.rhr.baselineMedianBpm,
      deltaAbsolute: m.rhr.deltaAbsoluteBpm,
      deltaPercent: m.rhr.deltaPercent,
      nObservations: dq.rhr.nObservations,
      lowConfidence: dq.rhr.lowConfidence,
      missingToday: m.rhr.todayBpm === null,
    },
    sleep: {
      todayMinutes: m.sleep.todayMinutes,
      baselineMinutes: m.sleep.baselineMedianMinutes,
      debtMinutes7d: m.sleep.debtMinutes7d,
      recentNObservations: dq.sleep.recentNObservations,
      lowConfidence: dq.sleep.lowConfidence,
      missingToday: m.sleep.todayMinutes === null,
    },
  };
}

/**
 * Per post-Phase-6.3 SHOULD-FIX #2: cap the stale fallback. Anything older
 * than this returns null (empty state) — better to show "no data yet" than
 * mislead with an arbitrarily old training state.
 */
const MAX_STALE_FALLBACK_DAYS = 7;

function calendarDateNDaysBefore(dateStr: string, n: number): string {
  const [yStr, mStr, dStr] = dateStr.split("-");
  const utc = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) - n);
  const d = new Date(utc);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Read the recovery slice of the analytics snapshot for `todayLocal`.
 * Falls back to the most-recent row within `MAX_STALE_FALLBACK_DAYS` with
 * `isStale: true`. Returns `null` when no rows exist OR the most-recent row
 * is older than the cap OR the jsonb fails schema validation.
 */
export async function getRecoveryAnalyticsForToday(
  db: Db,
  userId: string,
  todayLocal: string,
): Promise<RecoveryAnalyticsSummary | null> {
  const exact = await db
    .select({
      date: analyticsSnapshots.date,
      metrics: analyticsSnapshots.metrics,
      dataQuality: analyticsSnapshots.dataQuality,
    })
    .from(analyticsSnapshots)
    .where(
      and(
        eq(analyticsSnapshots.userId, userId),
        eq(analyticsSnapshots.date, todayLocal),
        eq(analyticsSnapshots.windowDays, 28),
      ),
    )
    .limit(1);
  if (exact[0]) return buildSummary(exact[0], false, userId);

  const minDate = calendarDateNDaysBefore(todayLocal, MAX_STALE_FALLBACK_DAYS);
  const fallback = await db
    .select({
      date: analyticsSnapshots.date,
      metrics: analyticsSnapshots.metrics,
      dataQuality: analyticsSnapshots.dataQuality,
    })
    .from(analyticsSnapshots)
    .where(
      and(
        eq(analyticsSnapshots.userId, userId),
        eq(analyticsSnapshots.windowDays, 28),
        gte(analyticsSnapshots.date, minDate),
      ),
    )
    .orderBy(desc(analyticsSnapshots.date))
    .limit(1);
  if (fallback[0]) return buildSummary(fallback[0], true, userId);
  return null;
}
