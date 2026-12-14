import type { GarminDataType } from "@athleteos/schemas/ingest";

import type { Normalizer } from "../types";
import { normalizeActivities } from "./activities";
import { normalizeActivitySummary } from "./activity-summary";
import { normalizeBodyBattery } from "./body-battery";
import { normalizeDailySummary } from "./daily-summary";
import { normalizeHrv } from "./hrv";
import { normalizeSleep } from "./sleep";
import { normalizeStress } from "./stress";
import { normalizeTrainingReadiness } from "./training-readiness";
import { normalizeTrainingStatus } from "./training-status";

export {
  normalizeActivities,
  normalizeActivitySummary,
  normalizeBodyBattery,
  normalizeDailySummary,
  normalizeHrv,
  normalizeSleep,
  normalizeStress,
  normalizeTrainingReadiness,
  normalizeTrainingStatus,
};

// Maps each Garmin data_type that has a normalizer to its function.
// `activity_details` (per-activity samples / GPS) is stored raw and decoded
// later when laps/samples land. `max_metrics` is unused because vo2max also
// arrives via training_status.
export const NORMALIZERS: Partial<Record<GarminDataType, Normalizer>> = {
  daily_summary: normalizeDailySummary,
  hrv: normalizeHrv,
  sleep: normalizeSleep,
  stress: normalizeStress,
  body_battery: normalizeBodyBattery,
  training_readiness: normalizeTrainingReadiness,
  training_status: normalizeTrainingStatus,
  activities: normalizeActivities,
  activity_summary: normalizeActivitySummary,
};
