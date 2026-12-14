import type { GarminDataType } from "@athleteos/schemas/ingest";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import type { Db } from "../db/client";
import { activities, garminRawSnapshots } from "../db/schema";
import type { NewActivity } from "../db/schema/activities";
import { upsertDailyHealthGroup } from "./daily-health-upsert";
import { NORMALIZERS } from "./normalizers";
import type {
  NormalizationOutcome,
  NormalizationOutput,
  SnapshotInput,
} from "./types";

/**
 * Normalize a set of garmin_raw_snapshots rows into canonical tables.
 *
 * Idempotent: re-running with the same snapshot ids reproduces the same
 * canonical state. Per-snapshot errors are isolated; a failure in one
 * snapshot does not block the others, and the raw snapshot is never deleted
 * or rolled back.
 */
export async function normalizeSnapshots(
  db: Db,
  snapshotIds: readonly string[],
): Promise<NormalizationOutcome[]> {
  if (snapshotIds.length === 0) return [];

  // Deterministic processing order (per post-implementation review): older
  // snapshots are processed first so that newer ones, processed later, win
  // the freshness gate. id is the tiebreaker for stable ordering across runs.
  const rows = await db
    .select({
      id: garminRawSnapshots.id,
      userId: garminRawSnapshots.userId,
      source: garminRawSnapshots.source,
      dataType: garminRawSnapshots.dataType,
      snapshotDate: garminRawSnapshots.snapshotDate,
      externalId: garminRawSnapshots.externalId,
      payload: garminRawSnapshots.payload,
      fetchedAt: garminRawSnapshots.fetchedAt,
    })
    .from(garminRawSnapshots)
    .where(inArray(garminRawSnapshots.id, snapshotIds as string[]))
    .orderBy(asc(garminRawSnapshots.fetchedAt), asc(garminRawSnapshots.id));

  const outcomes: NormalizationOutcome[] = [];
  for (const row of rows) {
    const dataType = row.dataType as GarminDataType;
    const normalizer = NORMALIZERS[dataType];
    if (!normalizer) {
      outcomes.push({
        snapshotId: row.id,
        dataType,
        status: "skipped",
        outputs: 0,
        applied: 0,
        reason: "no normalizer for data_type",
      });
      continue;
    }

    const snapshot: SnapshotInput = {
      id: row.id,
      userId: row.userId,
      source: row.source,
      dataType,
      snapshotDate: row.snapshotDate,
      externalId: row.externalId,
      payload: row.payload,
      fetchedAt: row.fetchedAt,
    };

    let outputs: NormalizationOutput[];
    try {
      outputs = normalizer(snapshot);
    } catch (err) {
      outcomes.push({
        snapshotId: row.id,
        dataType,
        status: "error",
        outputs: 0,
        applied: 0,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    let applied = 0;
    let writeError: string | null = null;
    let attempted = 0;
    for (const out of outputs) {
      if (out.kind === "noop") continue;
      attempted++;
      try {
        if (out.kind === "daily_health") {
          const r = await upsertDailyHealthGroup(db, {
            userId: snapshot.userId,
            date: out.date,
            group: out.group,
            snapshotId: snapshot.id,
            fetchedAt: snapshot.fetchedAt,
            values: out.values,
          });
          if (r.applied) applied++;
        } else if (out.kind === "activity") {
          const r = await upsertActivity(db, out.row);
          if (r.applied) applied++;
        }
      } catch (err) {
        writeError = err instanceof Error ? err.message : String(err);
        break;
      }
    }

    if (writeError) {
      outcomes.push({
        snapshotId: row.id,
        dataType,
        status: "error",
        outputs: attempted,
        applied,
        error: writeError,
      });
    } else if (attempted === 0) {
      // All outputs were noop.
      outcomes.push({
        snapshotId: row.id,
        dataType,
        status: "skipped",
        outputs: 0,
        applied: 0,
        reason: outputs[0]?.kind === "noop" ? outputs[0]?.reason : "no outputs",
      });
    } else {
      outcomes.push({
        snapshotId: row.id,
        dataType,
        status: "ok",
        outputs: attempted,
        applied,
      });
    }
  }
  return outcomes;
}

/**
 * Upsert a single activity by (user_id, source, source_activity_id), full
 * overwrite on conflict so a corrected normalizer can repair existing rows.
 *
 * The unique index is partial (`WHERE source_activity_id IS NOT NULL`). Per
 * post-implementation review: rows lacking a source_activity_id cannot dedupe
 * via the unique index, so a defensive fallback INSERT would duplicate the
 * row on every replay. We skip these rows. Garmin always provides activityId
 * for synced activities; manual UI entries will land via a separate
 * code path in a later phase.
 */
async function upsertActivity(db: Db, row: NewActivity): Promise<{ applied: boolean }> {
  if (row.sourceActivityId === null || row.sourceActivityId === undefined) {
    return { applied: false };
  }
  const inserted = await db
    .insert(activities)
    .values(row)
    .onConflictDoUpdate({
      target: [activities.userId, activities.source, activities.sourceActivityId],
      targetWhere: sql`"source_activity_id" IS NOT NULL`,
      set: {
        // COALESCE-merge: a richer normalizer (activity_summary) shouldn't
        // erase a field that the lighter daily-activity normalizer filled,
        // and vice-versa. Whichever payload has a non-null value wins.
        type: sql`COALESCE(EXCLUDED."type", "activities"."type")`,
        title: sql`COALESCE(EXCLUDED."title", "activities"."title")`,
        startedAt: sql`COALESCE(EXCLUDED."started_at", "activities"."started_at")`,
        endedAt: sql`COALESCE(EXCLUDED."ended_at", "activities"."ended_at")`,
        timezone: sql`COALESCE(EXCLUDED."timezone", "activities"."timezone")`,
        durationSeconds: sql`COALESCE(EXCLUDED."duration_seconds", "activities"."duration_seconds")`,
        movingDurationSeconds: sql`COALESCE(EXCLUDED."moving_duration_seconds", "activities"."moving_duration_seconds")`,
        distanceMeters: sql`COALESCE(EXCLUDED."distance_meters", "activities"."distance_meters")`,
        elevationGainMeters: sql`COALESCE(EXCLUDED."elevation_gain_meters", "activities"."elevation_gain_meters")`,
        elevationLossMeters: sql`COALESCE(EXCLUDED."elevation_loss_meters", "activities"."elevation_loss_meters")`,
        avgHr: sql`COALESCE(EXCLUDED."avg_hr", "activities"."avg_hr")`,
        maxHr: sql`COALESCE(EXCLUDED."max_hr", "activities"."max_hr")`,
        avgPaceSecPerKm: sql`COALESCE(EXCLUDED."avg_pace_sec_per_km", "activities"."avg_pace_sec_per_km")`,
        bestPaceSecPerKm: sql`COALESCE(EXCLUDED."best_pace_sec_per_km", "activities"."best_pace_sec_per_km")`,
        avgPower: sql`COALESCE(EXCLUDED."avg_power", "activities"."avg_power")`,
        maxPower: sql`COALESCE(EXCLUDED."max_power", "activities"."max_power")`,
        avgCadence: sql`COALESCE(EXCLUDED."avg_cadence", "activities"."avg_cadence")`,
        calories: sql`COALESCE(EXCLUDED."calories", "activities"."calories")`,
        trainingLoad: sql`COALESCE(EXCLUDED."training_load", "activities"."training_load")`,
        aerobicTrainingEffect: sql`COALESCE(EXCLUDED."aerobic_training_effect", "activities"."aerobic_training_effect")`,
        anaerobicTrainingEffect: sql`COALESCE(EXCLUDED."anaerobic_training_effect", "activities"."anaerobic_training_effect")`,
        recoveryTimeHours: sql`COALESCE(EXCLUDED."recovery_time_hours", "activities"."recovery_time_hours")`,
        rawSnapshotId: sql`EXCLUDED."raw_snapshot_id"`,
        updatedAt: sql`now()`,
      },
    })
    .returning({ id: activities.id });
  return { applied: inserted.length > 0 };
}

/**
 * Convenience helper: fetch all snapshot ids for a (user, date) pair and
 * normalize them. Used by the manual replay CLI and by Phase 3 tests.
 */
export async function normalizeUserDate(
  db: Db,
  userId: string,
  date: string,
): Promise<NormalizationOutcome[]> {
  const ids = await db
    .select({ id: garminRawSnapshots.id })
    .from(garminRawSnapshots)
    .where(
      and(
        eq(garminRawSnapshots.userId, userId),
        eq(garminRawSnapshots.snapshotDate, date),
      ),
    );
  return normalizeSnapshots(
    db,
    ids.map((r) => r.id),
  );
}
