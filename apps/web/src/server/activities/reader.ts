import { and, desc, eq, gte } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { activities } from "@/server/db/schema";

export interface ActivitySummary {
  id: string;
  type: string;
  title: string | null;
  startedAt: Date;
  durationSeconds: number | null;
  distanceMeters: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgPaceSecPerKm: number | null;
  trainingLoad: number | null;
  aerobicTrainingEffect: number | null;
  anaerobicTrainingEffect: number | null;
}

export interface ActivityDetail extends ActivitySummary {
  endedAt: Date | null;
  timezone: string | null;
  movingDurationSeconds: number | null;
  elevationGainMeters: number | null;
  elevationLossMeters: number | null;
  bestPaceSecPerKm: number | null;
  avgPower: number | null;
  maxPower: number | null;
  avgCadence: number | null;
  calories: number | null;
  recoveryTimeHours: number | null;
  perceivedEffort: number | null;
  notes: string | null;
}

const numericOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Read the most recent activities for a user. Server-side pagination via
 * `sinceDays` to bound the result; the trainings list page caller decides
 * the window (default 90 to match the backfill horizon).
 */
export async function getActivitiesForUser(
  db: Db,
  userId: string,
  options: { sinceDays?: number; limit?: number } = {},
): Promise<ActivitySummary[]> {
  const sinceDays = options.sinceDays ?? 90;
  const limit = options.limit ?? 200;
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);

  const rows = await db
    .select()
    .from(activities)
    .where(and(eq(activities.userId, userId), gte(activities.startedAt, since)))
    .orderBy(desc(activities.startedAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    startedAt: r.startedAt,
    durationSeconds: numericOrNull(r.durationSeconds),
    distanceMeters: numericOrNull(r.distanceMeters),
    avgHr: numericOrNull(r.avgHr),
    maxHr: numericOrNull(r.maxHr),
    avgPaceSecPerKm: numericOrNull(r.avgPaceSecPerKm),
    trainingLoad: numericOrNull(r.trainingLoad),
    aerobicTrainingEffect: numericOrNull(r.aerobicTrainingEffect),
    anaerobicTrainingEffect: numericOrNull(r.anaerobicTrainingEffect),
  }));
}

/**
 * Read a single activity by id, scoped to the calling user. Returns null if
 * the activity does not exist OR belongs to a different user — never leaks
 * existence of other users' rows.
 */
export async function getActivityForUser(
  db: Db,
  userId: string,
  activityId: string,
): Promise<ActivityDetail | null> {
  const rows = await db
    .select()
    .from(activities)
    .where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    timezone: r.timezone,
    durationSeconds: numericOrNull(r.durationSeconds),
    movingDurationSeconds: numericOrNull(r.movingDurationSeconds),
    distanceMeters: numericOrNull(r.distanceMeters),
    elevationGainMeters: numericOrNull(r.elevationGainMeters),
    elevationLossMeters: numericOrNull(r.elevationLossMeters),
    avgHr: numericOrNull(r.avgHr),
    maxHr: numericOrNull(r.maxHr),
    avgPaceSecPerKm: numericOrNull(r.avgPaceSecPerKm),
    bestPaceSecPerKm: numericOrNull(r.bestPaceSecPerKm),
    avgPower: numericOrNull(r.avgPower),
    maxPower: numericOrNull(r.maxPower),
    avgCadence: numericOrNull(r.avgCadence),
    calories: numericOrNull(r.calories),
    trainingLoad: numericOrNull(r.trainingLoad),
    aerobicTrainingEffect: numericOrNull(r.aerobicTrainingEffect),
    anaerobicTrainingEffect: numericOrNull(r.anaerobicTrainingEffect),
    recoveryTimeHours: numericOrNull(r.recoveryTimeHours),
    perceivedEffort: numericOrNull(r.perceivedEffort),
    notes: r.notes,
  };
}
