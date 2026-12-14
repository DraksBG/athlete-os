import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

const num = z.number().nullish();

const sleepSchema = z
  .object({
    restingHeartRate: num,
    dailySleepDTO: z
      .object({
        sleepTimeSeconds: num,
        deepSleepSeconds: num,
        lightSleepSeconds: num,
        remSleepSeconds: num,
        awakeSleepSeconds: num,
        avgHeartRate: num,
        sleepScores: z
          .object({
            overall: z
              .object({
                value: num,
              })
              .passthrough()
              .nullish(),
          })
          .passthrough()
          .nullish(),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

const secToMin = (s: number | null | undefined): number | null =>
  typeof s !== "number" ? null : Math.round(s / 60);

const round = (n: number | null | undefined): number | null =>
  typeof n !== "number" ? null : Math.round(n);

export const normalizeSleep: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = sleepSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "sleep payload not an object" }];
  }
  const dto = parsed.data.dailySleepDTO;
  if (!dto) {
    return [{ kind: "noop", reason: "sleep payload has no dailySleepDTO" }];
  }
  return [
    {
      kind: "daily_health",
      group: "sleep",
      date: snapshot.snapshotDate,
      values: {
        sleep_score: round(dto.sleepScores?.overall?.value),
        sleep_duration_minutes: secToMin(dto.sleepTimeSeconds),
        deep_sleep_minutes: secToMin(dto.deepSleepSeconds),
        light_sleep_minutes: secToMin(dto.lightSleepSeconds),
        rem_sleep_minutes: secToMin(dto.remSleepSeconds),
        awake_minutes: secToMin(dto.awakeSleepSeconds),
        avg_hr: round(dto.avgHeartRate),
      },
    },
  ];
};
