import type { GarminDataType } from "@athleteos/schemas/ingest";

// Each group owns a fixed set of columns on daily_health_summaries.
// Multiple data_types may map to the same group, but writes from any
// data_type into a group always set:
//   {group}_from_snapshot_id, {group}_from_fetched_at
// and the freshness gate (see daily-health-upsert.ts) makes sure an
// older snapshot can never overwrite newer normalized values for that
// group's columns.
export const DAILY_HEALTH_GROUPS = [
  "daily_summary",
  "hrv",
  "sleep",
  "stress",
  "body_battery",
  "training_readiness",
  "training_status",
] as const;

export type DailyHealthGroup = (typeof DAILY_HEALTH_GROUPS)[number];

// Column ownership. Snake_case to match DB column names. Source of truth for
// the upsert SQL builder.
export const GROUP_COLUMNS: Record<DailyHealthGroup, readonly string[]> = {
  daily_summary: [
    "steps",
    "floors",
    "calories_total",
    "calories_active",
    "intensity_minutes",
    "resting_hr",
    "min_hr",
    "max_hr",
    "respiration_avg",
    "pulse_ox_avg",
  ],
  hrv: [
    "hrv_avg",
    "hrv_7d_avg",
    "hrv_baseline_low",
    "hrv_baseline_high",
    "hrv_status",
  ],
  sleep: [
    "sleep_score",
    "sleep_duration_minutes",
    "deep_sleep_minutes",
    "light_sleep_minutes",
    "rem_sleep_minutes",
    "awake_minutes",
    "avg_hr",
  ],
  stress: ["stress_avg", "stress_max"],
  body_battery: [
    "body_battery_morning",
    "body_battery_evening",
    "body_battery_min",
    "body_battery_max",
  ],
  training_readiness: ["garmin_training_readiness"],
  training_status: ["garmin_training_status", "garmin_recovery_time_hours", "vo2max"],
};

// Maps the raw snapshot's data_type to its target group on
// daily_health_summaries. Data types not in this map either target a different
// canonical table (activities) or are intentionally unhandled this phase
// (max_metrics, activity_details).
export const DATA_TYPE_TO_GROUP: Partial<Record<GarminDataType, DailyHealthGroup>> = {
  daily_summary: "daily_summary",
  hrv: "hrv",
  sleep: "sleep",
  stress: "stress",
  body_battery: "body_battery",
  training_readiness: "training_readiness",
  training_status: "training_status",
};

export function isDailyHealthDataType(
  dataType: GarminDataType,
): dataType is keyof typeof DATA_TYPE_TO_GROUP & GarminDataType {
  return dataType in DATA_TYPE_TO_GROUP;
}
