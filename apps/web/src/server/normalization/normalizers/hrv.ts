import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

const num = z.number().nullish();

const hrvSchema = z
  .object({
    hrvSummary: z
      .object({
        lastNightAvg: num,
        weeklyAvg: num,
        baseline: z
          .object({
            lowUpper: num,
            balancedUpper: num,
          })
          .passthrough()
          .nullish(),
        status: z.string().nullish(),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

export const normalizeHrv: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = hrvSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "hrv payload not an object" }];
  }
  const s = parsed.data.hrvSummary;
  if (!s) {
    return [{ kind: "noop", reason: "hrv payload has no hrvSummary" }];
  }
  return [
    {
      kind: "daily_health",
      group: "hrv",
      date: snapshot.snapshotDate,
      values: {
        hrv_avg: s.lastNightAvg ?? null,
        hrv_7d_avg: s.weeklyAvg ?? null,
        hrv_baseline_low: s.baseline?.lowUpper ?? null,
        hrv_baseline_high: s.baseline?.balancedUpper ?? null,
        hrv_status: s.status ?? null,
      },
    },
  ];
};
