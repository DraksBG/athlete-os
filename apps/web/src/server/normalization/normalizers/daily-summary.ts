import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

const num = z.number().nullish();
const int = z.number().int().nullish();

const dailySummarySchema = z
  .object({
    calendarDate: z.string().optional(),
    totalSteps: int,
    floorsAscended: num,
    totalKilocalories: int,
    activeKilocalories: int,
    moderateIntensityMinutes: int,
    vigorousIntensityMinutes: int,
    restingHeartRate: int,
    minHeartRate: int,
    maxHeartRate: int,
    avgWakingRespirationValue: num,
    averageSpo2: num,
  })
  .passthrough();

export const normalizeDailySummary: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = dailySummarySchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "daily_summary payload not an object" }];
  }
  const p = parsed.data;
  const moderate = p.moderateIntensityMinutes ?? null;
  const vigorous = p.vigorousIntensityMinutes ?? null;
  // Garmin rule: vigorous minutes count double toward the daily intensity
  // target. Match the same convention.
  const intensity =
    moderate === null && vigorous === null
      ? null
      : (moderate ?? 0) + (vigorous ?? 0) * 2;

  return [
    {
      kind: "daily_health",
      group: "daily_summary",
      date: snapshot.snapshotDate,
      values: {
        steps: p.totalSteps ?? null,
        floors: p.floorsAscended ?? null,
        calories_total: p.totalKilocalories ?? null,
        calories_active: p.activeKilocalories ?? null,
        intensity_minutes: intensity,
        resting_hr: p.restingHeartRate ?? null,
        min_hr: p.minHeartRate ?? null,
        max_hr: p.maxHeartRate ?? null,
        respiration_avg: p.avgWakingRespirationValue ?? null,
        pulse_ox_avg: p.averageSpo2 ?? null,
      },
    },
  ];
};
