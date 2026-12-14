import { z } from "zod";

import type { NormalizationOutput, Normalizer } from "../types";

// The Garmin body-battery payload from `get_body_battery(cdate, cdate)` is a
// list with (typically) one element for the requested day. Each element has a
// `bodyBatteryValuesArray: [[timestampMs, value], ...]` series and convenience
// scalars: `charged`, `drained`.
//
// Phase 3 only populates min/max from the series. body_battery_morning and
// body_battery_evening need proper local-day bucketing (per post-implementation
// review — UTC-noon splitting is misleading for users not in UTC). Those two
// columns are written elsewhere (or left NULL) until local-time normalization
// lands.

const num = z.number().nullish();

const valueRowSchema = z.tuple([z.number(), z.number()]).rest(z.unknown());

const bodyBatteryDaySchema = z
  .object({
    date: z.string().optional(),
    bodyBatteryValuesArray: z.array(valueRowSchema).nullish(),
    charged: num,
    drained: num,
  })
  .passthrough();

const bodyBatterySchema = z.array(bodyBatteryDaySchema);

export const normalizeBodyBattery: Normalizer = (snapshot): NormalizationOutput[] => {
  const parsed = bodyBatterySchema.safeParse(snapshot.payload);
  if (!parsed.success) {
    return [{ kind: "noop", reason: "body_battery payload not an array" }];
  }
  const day = parsed.data.find((d) => d.date === snapshot.snapshotDate) ?? parsed.data[0];
  if (!day) {
    return [{ kind: "noop", reason: "body_battery payload empty" }];
  }
  const series = day.bodyBatteryValuesArray ?? [];
  if (series.length === 0) {
    return [{ kind: "noop", reason: "body_battery has no values series" }];
  }

  let minVal: number | null = null;
  let maxVal: number | null = null;
  for (const [, val] of series) {
    if (typeof val !== "number") continue;
    minVal = minVal === null ? val : Math.min(minVal, val);
    maxVal = maxVal === null ? val : Math.max(maxVal, val);
  }

  return [
    {
      kind: "daily_health",
      group: "body_battery",
      date: snapshot.snapshotDate,
      values: {
        // body_battery_morning / body_battery_evening intentionally omitted
        // (NULL) until local-time bucketing lands. The freshness gate writes
        // NULL into these columns for now; they'll be populated by a future
        // normalizer that has access to the user's timezone.
        body_battery_min: minVal,
        body_battery_max: maxVal,
      },
    },
  ];
};
