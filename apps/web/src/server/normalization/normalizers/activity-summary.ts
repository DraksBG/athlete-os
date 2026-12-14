import { z } from "zod";

import type { NewActivity } from "../../db/schema/activities";
import type { NormalizationOutput, Normalizer } from "../types";

// Garmin's `get_activity(id)` returns the rich per-activity payload that the
// daily `get_activities_fordate` summary omits — maxHR, avgPower, training
// load, aerobic / anaerobic training effect, etc. The `summaryDTO` block
// holds the numeric metrics we want.
//
// We emit an `activity` output keyed by source_activity_id; the orchestrator's
// upsert is COALESCE-merge, so non-null fields here enrich the existing row
// without erasing fields the daily-summary normalizer already filled.

const num = z.number().nullish();

const summaryDtoSchema = z
  .object({
    averageHR: num,
    maxHR: num,
    averageSpeed: num,
    maxSpeed: num,
    averagePower: num,
    maxPower: num,
    averageRunCadence: num,
    averageBikeCadence: num,
    calories: num,
    distance: num,
    duration: num,
    movingDuration: num,
    elevationGain: num,
    elevationLoss: num,
    activityTrainingLoad: num,
    aerobicTrainingEffect: num,
    anaerobicTrainingEffect: num,
    minActivityRecoveryTimeInHours: num,
    startTimeGMT: z.string().nullish(),
    startTimeLocal: z.string().nullish(),
  })
  .passthrough();

const payloadSchema = z
  .object({
    activityId: z.union([z.number(), z.string()]).nullish(),
    activityName: z.string().nullish(),
    activityType: z
      .object({ typeKey: z.string().nullish() })
      .passthrough()
      .nullish(),
    timeZoneUnitDTO: z
      .object({ unitKey: z.string().nullish() })
      .passthrough()
      .nullish(),
    summaryDTO: summaryDtoSchema.nullish(),
  })
  .passthrough();

const round = (n: number | null | undefined): number | null =>
  typeof n !== "number" ? null : Math.round(n);

const MIN_PACE_SEC_PER_KM = 120;
const MAX_PACE_SEC_PER_KM = 1800;

function speedToPaceSecPerKm(metersPerSec: number | null | undefined): number | null {
  if (typeof metersPerSec !== "number" || metersPerSec <= 0) return null;
  const pace = 1000 / metersPerSec;
  if (!Number.isFinite(pace)) return null;
  if (pace < MIN_PACE_SEC_PER_KM || pace > MAX_PACE_SEC_PER_KM) return null;
  return pace;
}

function parseGmt(s: string | null | undefined): Date | null {
  if (!s) return null;
  const normalized = /[TZ]/.test(s) ? s : `${s.replace(" ", "T")}Z`;
  const d = new Date(normalized);
  return Number.isFinite(d.getTime()) ? d : null;
}

export const normalizeActivitySummary: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = payloadSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "activity_summary payload not an object" }];
  }
  const a = parsed.data;
  const sd = a.summaryDTO ?? null;
  const sourceActivityId =
    a.activityId === null || a.activityId === undefined
      ? null
      : String(a.activityId);
  if (!sourceActivityId) {
    return [{ kind: "noop", reason: "activity_summary missing activityId" }];
  }

  const startedAt = parseGmt(sd?.startTimeGMT);
  // The base activity row was already created by the daily-activities
  // normalizer, so a missing startTimeGMT here just means we leave it alone
  // via the COALESCE merge; the upsert will use this value if present, else
  // keep the existing row's value.
  const fallbackStart = new Date(0);
  const durationSec = sd?.duration ?? null;
  const endedAt =
    startedAt && durationSec !== null
      ? new Date(startedAt.getTime() + durationSec * 1000)
      : null;

  const cadence = sd?.averageRunCadence ?? sd?.averageBikeCadence ?? null;

  const row: NewActivity = {
    userId: snapshot.userId,
    source: snapshot.source,
    sourceActivityId,
    type: a.activityType?.typeKey ?? "unknown",
    title: a.activityName ?? null,
    // startedAt is NOT NULL in the schema; on enrich we always pass the new
    // value when present, otherwise a sentinel that COALESCE replaces with
    // the existing row's started_at. Using the unix epoch is OK because the
    // upsert's `set` clause for startedAt is COALESCE(EXCLUDED, existing) —
    // we only "win" if EXCLUDED is non-null. The insert-path (no row exists
    // yet) is unreachable: activity_summary always follows the daily
    // activities ingest in the same group.
    startedAt: startedAt ?? fallbackStart,
    endedAt,
    timezone: a.timeZoneUnitDTO?.unitKey ?? null,
    durationSeconds: round(durationSec),
    movingDurationSeconds: round(sd?.movingDuration),
    distanceMeters: sd?.distance ?? null,
    elevationGainMeters: sd?.elevationGain ?? null,
    elevationLossMeters: sd?.elevationLoss ?? null,
    avgHr: round(sd?.averageHR),
    maxHr: round(sd?.maxHR),
    avgPaceSecPerKm: speedToPaceSecPerKm(sd?.averageSpeed),
    bestPaceSecPerKm: speedToPaceSecPerKm(sd?.maxSpeed),
    avgPower: round(sd?.averagePower),
    maxPower: round(sd?.maxPower),
    avgCadence: cadence,
    calories: round(sd?.calories),
    trainingLoad: sd?.activityTrainingLoad ?? null,
    aerobicTrainingEffect: sd?.aerobicTrainingEffect ?? null,
    anaerobicTrainingEffect: sd?.anaerobicTrainingEffect ?? null,
    recoveryTimeHours: sd?.minActivityRecoveryTimeInHours ?? null,
    perceivedEffort: null,
    notes: null,
    rawSnapshotId: snapshot.id,
  };

  return [{ kind: "activity", row }];
};
