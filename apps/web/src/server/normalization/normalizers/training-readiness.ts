import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

// `get_training_readiness(cdate)` returns either an object or a list of one
// object depending on the device. Accept both.

const num = z.number().nullish();

const trainingReadinessObjSchema = z
  .object({
    score: num,
  })
  .passthrough();

const trainingReadinessSchema = z.union([
  trainingReadinessObjSchema,
  z.array(trainingReadinessObjSchema),
]);

export const normalizeTrainingReadiness: Normalizer = (
  snapshot,
): NormalizationOutput[] => {
  const parsed = trainingReadinessSchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "training_readiness payload shape unrecognized" }];
  }
  const obj = Array.isArray(parsed.data) ? parsed.data[0] : parsed.data;
  if (!obj || obj.score === undefined || obj.score === null) {
    return [{ kind: "noop", reason: "training_readiness has no score" }];
  }
  return [
    {
      kind: "daily_health",
      group: "training_readiness",
      date: snapshot.snapshotDate,
      values: {
        garmin_training_readiness: Math.round(obj.score),
      },
    },
  ];
};
