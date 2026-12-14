import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

const num = z.number().nullish();

const stressSchema = z
  .object({
    avgStressLevel: num,
    maxStressLevel: num,
  })
  .passthrough();

export const normalizeStress: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = stressSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "stress payload not an object" }];
  }
  const p = parsed.data;
  if (p.avgStressLevel === undefined && p.maxStressLevel === undefined) {
    return [{ kind: "noop", reason: "stress payload has no aggregates" }];
  }
  return [
    {
      kind: "daily_health",
      group: "stress",
      date: snapshot.snapshotDate,
      values: {
        stress_avg: p.avgStressLevel ?? null,
        stress_max: p.maxStressLevel ?? null,
      },
    },
  ];
};
