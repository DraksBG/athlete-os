import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

// Training status payload is keyed by deviceId under
// `mostRecentTrainingStatus.latestTrainingStatusData`. We pick the entry whose
// calendarDate matches the snapshot date; if none matches we take the first.
// vo2max comes from `mostRecentVO2Max.generic.vo2MaxPreciseValue`.

const num = z.number().nullish();

const deviceStatusSchema = z
  .object({
    calendarDate: z.string().optional(),
    trainingStatus: z.union([z.number(), z.string()]).nullish(),
    trainingStatusFeedbackPhrase: z.string().nullish(),
    acuteTrainingLoadDTO: z
      .object({
        dailyTrainingLoadAcute: num,
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

const trainingStatusSchema = z
  .object({
    mostRecentTrainingStatus: z
      .object({
        latestTrainingStatusData: z.record(z.string(), deviceStatusSchema).nullish(),
      })
      .passthrough()
      .nullish(),
    mostRecentVO2Max: z
      .object({
        generic: z
          .object({
            vo2MaxPreciseValue: num,
            vo2MaxValue: num,
          })
          .passthrough()
          .nullish(),
      })
      .passthrough()
      .nullish(),
    recoveryTimeInHoursForUser: num,
  })
  .passthrough();

const RECOVERY_TIME_KEYS = [
  "recoveryTimeInHoursForUser",
  "recoveryTimeHours",
] as const;

export const normalizeTrainingStatus: Normalizer = (
  snapshot,
): NormalizationOutput[] => {
  const parsed = trainingStatusSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "training_status payload shape unrecognized" }];
  }
  const p = parsed.data;
  const devices = p.mostRecentTrainingStatus?.latestTrainingStatusData ?? {};
  const entries = Object.values(devices);
  const entryForDate =
    entries.find((e) => e.calendarDate === snapshot.snapshotDate) ?? entries[0];
  const statusRaw = entryForDate?.trainingStatus;
  const trainingStatus =
    typeof statusRaw === "number"
      ? String(statusRaw)
      : (statusRaw ?? null);

  // Garmin sometimes ships recovery time at the top level, sometimes inside
  // training-readiness. Prefer the value present in this payload.
  const rawAny = snapshot.payload as Record<string, unknown> | null;
  let recoveryHours: number | null = null;
  if (rawAny && typeof rawAny === "object") {
    for (const key of RECOVERY_TIME_KEYS) {
      const v = (rawAny as Record<string, unknown>)[key];
      if (typeof v === "number") {
        recoveryHours = v;
        break;
      }
    }
  }

  const generic = p.mostRecentVO2Max?.generic;
  const vo2max = generic?.vo2MaxPreciseValue ?? generic?.vo2MaxValue ?? null;

  if (trainingStatus === null && recoveryHours === null && vo2max === null) {
    return [{ kind: "noop", reason: "training_status has no usable fields" }];
  }

  return [
    {
      kind: "daily_health",
      group: "training_status",
      date: snapshot.snapshotDate,
      values: {
        garmin_training_status: trainingStatus,
        garmin_recovery_time_hours: recoveryHours,
        vo2max,
      },
    },
  ];
};
