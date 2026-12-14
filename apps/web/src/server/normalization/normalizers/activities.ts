import { z } from "zod";

import type { NewActivity } from "../../db/schema/activities";
import type { NormalizationOutput, Normalizer } from "../types";

// Garmin's `get_activities_fordate(fordate)` returns a wrapper:
//   {
//     "ActivitiesForDay": { "payload": [<activity>, ...], "successful": ... },
//     "AllDayHR": { ... },
//     "SleepTimes": { ... }
//   }
// We iterate ActivitiesForDay.payload[].
//
// Per-activity field references (Garmin shape):
//   activityId (number)
//   activityName (string)
//   activityType.typeKey (string, e.g. "running")
//   startTimeGMT (string "YYYY-MM-DD HH:MM:SS", treat as UTC)
//   startTimeLocal (string)
//   duration (seconds, float)
//   movingDuration (seconds, float)
//   distance (meters, float)
//   elevationGain (meters, float)
//   elevationLoss (meters, float)
//   averageHR (int)
//   maxHR (int)
//   averageSpeed (m/s, float)
//   maxSpeed (m/s, float)
//   averageRunningCadenceInStepsPerMinute (float)
//   avgPower (int)
//   maxPower (int)
//   calories (int)
//   activityTrainingLoad (float)
//   aerobicTrainingEffect (float)
//   anaerobicTrainingEffect (float)
//   minActivityRecoveryTimeInHours (float, optional)

const num = z.number().nullish();

const activitySchema = z
  .object({
    activityId: z.union([z.number(), z.string()]).nullish(),
    activityName: z.string().nullish(),
    activityType: z
      .object({
        typeKey: z.string().nullish(),
      })
      .passthrough()
      .nullish(),
    startTimeGMT: z.string().nullish(),
    startTimeLocal: z.string().nullish(),
    timeZoneId: z.string().nullish(),
    duration: num,
    movingDuration: num,
    distance: num,
    elevationGain: num,
    elevationLoss: num,
    averageHR: num,
    maxHR: num,
    averageSpeed: num,
    maxSpeed: num,
    averageRunningCadenceInStepsPerMinute: num,
    avgPower: num,
    maxPower: num,
    calories: num,
    activityTrainingLoad: num,
    aerobicTrainingEffect: num,
    anaerobicTrainingEffect: num,
    minActivityRecoveryTimeInHours: num,
  })
  .passthrough();

const wrapperSchema = z
  .object({
    ActivitiesForDay: z
      .object({
        payload: z.array(activitySchema).nullish(),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

const round = (n: number | null | undefined): number | null =>
  typeof n !== "number" ? null : Math.round(n);

// Garmin's startTimeGMT looks like "2026-05-10 14:30:00" — append 'Z' to
// parse as UTC. If it already has a 'T' or 'Z', leave it alone.
function parseGmt(s: string | null | undefined): Date | null {
  if (!s) return null;
  const normalized = /[TZ]/.test(s) ? s : `${s.replace(" ", "T")}Z`;
  const d = new Date(normalized);
  return Number.isFinite(d.getTime()) ? d : null;
}

// Plausible human pace bounds (per post-implementation review): 2:00 / km
// (world-record marathon pace) → 30:00 / km (slow walk). Anything outside
// this band is a Garmin sensor anomaly — dropping it prevents downstream
// analytics from being polluted.
const MIN_PACE_SEC_PER_KM = 120;
const MAX_PACE_SEC_PER_KM = 1800;

function speedToPaceSecPerKm(metersPerSec: number | null | undefined): number | null {
  if (typeof metersPerSec !== "number" || metersPerSec <= 0) return null;
  const pace = 1000 / metersPerSec;
  if (!Number.isFinite(pace)) return null;
  if (pace < MIN_PACE_SEC_PER_KM || pace > MAX_PACE_SEC_PER_KM) return null;
  return pace;
}

export const normalizeActivities: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = wrapperSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "activities payload not an object" }];
  }
  const list = parsed.data.ActivitiesForDay?.payload ?? [];
  if (list.length === 0) {
    return [{ kind: "noop", reason: "no activities for day" }];
  }

  const outputs: NormalizationOutput[] = [];
  for (const a of list) {
    const startedAt = parseGmt(a.startTimeGMT);
    if (!startedAt) continue; // skip malformed activities; never throw
    const sourceActivityId =
      a.activityId === null || a.activityId === undefined
        ? null
        : String(a.activityId);
    const type = a.activityType?.typeKey ?? "unknown";
    const durationSec = a.duration ?? null;
    const endedAt =
      durationSec === null
        ? null
        : new Date(startedAt.getTime() + durationSec * 1000);

    const row: NewActivity = {
      userId: snapshot.userId,
      source: snapshot.source,
      sourceActivityId,
      type,
      title: a.activityName ?? null,
      startedAt,
      endedAt,
      timezone: a.timeZoneId ?? null,
      durationSeconds: round(durationSec),
      movingDurationSeconds: round(a.movingDuration),
      distanceMeters: a.distance ?? null,
      elevationGainMeters: a.elevationGain ?? null,
      elevationLossMeters: a.elevationLoss ?? null,
      avgHr: round(a.averageHR),
      maxHr: round(a.maxHR),
      avgPaceSecPerKm: speedToPaceSecPerKm(a.averageSpeed),
      bestPaceSecPerKm: speedToPaceSecPerKm(a.maxSpeed),
      avgPower: round(a.avgPower),
      maxPower: round(a.maxPower),
      avgCadence: a.averageRunningCadenceInStepsPerMinute ?? null,
      calories: round(a.calories),
      trainingLoad: a.activityTrainingLoad ?? null,
      aerobicTrainingEffect: a.aerobicTrainingEffect ?? null,
      anaerobicTrainingEffect: a.anaerobicTrainingEffect ?? null,
      recoveryTimeHours: a.minActivityRecoveryTimeInHours ?? null,
      perceivedEffort: null,
      notes: null,
      rawSnapshotId: snapshot.id,
    };
    outputs.push({ kind: "activity", row });
  }

  if (outputs.length === 0) {
    return [{ kind: "noop", reason: "all activities had unparseable start times" }];
  }
  return outputs;
};
