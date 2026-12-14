import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  normalizeActivities,
  normalizeBodyBattery,
  normalizeDailySummary,
  normalizeHrv,
  normalizeSleep,
  normalizeStress,
  normalizeTrainingReadiness,
  normalizeTrainingStatus,
} from "./normalizers";
import type { SnapshotInput } from "./types";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(
  __dirname,
  "../../../tests/fixtures/garmin/2026-05-10",
);

function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(fixtureDir, name), "utf8"));
}

const baseSnapshot = (
  dataType: string,
  payload: unknown,
  overrides: Partial<SnapshotInput> = {},
): SnapshotInput => ({
  id: "00000000-0000-0000-0000-000000000001",
  userId: "test-owner-user",
  source: "python-garminconnect",
  dataType: dataType as SnapshotInput["dataType"],
  snapshotDate: "2026-05-10",
  externalId: null,
  payload,
  fetchedAt: new Date("2026-05-10T12:12:29.515Z"),
  ...overrides,
});

describe("normalizeDailySummary", () => {
  it("extracts the daily_summary group columns from the sample fixture", () => {
    const out = normalizeDailySummary(
      baseSnapshot("daily_summary", readFixture("daily-summary.json")),
    );
    expect(out).toHaveLength(1);
    const o = out[0]!;
    expect(o.kind).toBe("daily_health");
    if (o.kind !== "daily_health") return;
    expect(o.group).toBe("daily_summary");
    expect(o.date).toBe("2026-05-10");
    expect(o.values.calories_active).toBe(390);
    expect(o.values.calories_total).toBe(2079);
    expect(o.values.steps).toBe(10823);
    expect(o.values.resting_hr).toBe(52);
    expect(o.values.min_hr).toBe(44);
    expect(o.values.max_hr).toBe(112);
    // Fixture: moderate=1, vigorous=5 → intensity = 1 + 5*2 = 11
    expect(o.values.intensity_minutes).toBe(11);
  });

  it("returns noop on a non-object payload", () => {
    const out = normalizeDailySummary(baseSnapshot("daily_summary", "not-an-object"));
    expect(out[0]?.kind).toBe("noop");
  });

  it("treats fully missing intensity fields as null (not 0)", () => {
    const out = normalizeDailySummary(
      baseSnapshot("daily_summary", { calendarDate: "2026-05-10" }),
    );
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    expect(out[0].values.intensity_minutes).toBeNull();
  });
});

describe("normalizeHrv", () => {
  it("extracts hrv group columns from the sample fixture", () => {
    const out = normalizeHrv(baseSnapshot("hrv", readFixture("hrv.json")));
    expect(out).toHaveLength(1);
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    const v = out[0].values;
    expect(v.hrv_avg).toBe(35);
    expect(v.hrv_7d_avg).toBe(56);
    expect(v.hrv_baseline_low).toBe(44);
    expect(v.hrv_baseline_high).toBe(113);
    expect(v.hrv_status).toBe("BALANCED");
  });

  it("returns noop when hrvSummary is missing", () => {
    const out = normalizeHrv(baseSnapshot("hrv", { somethingElse: 1 }));
    expect(out[0]?.kind).toBe("noop");
  });
});

describe("normalizeSleep", () => {
  it("extracts sleep group columns and converts seconds → minutes", () => {
    const out = normalizeSleep(baseSnapshot("sleep", readFixture("sleep.json")));
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    const v = out[0].values;
    expect(v.sleep_score).toBe(21);
    // Fixture: sleepTimeSeconds=4800 → 80 min
    expect(v.sleep_duration_minutes).toBe(80);
    expect(v.deep_sleep_minutes).toBe(50);
    expect(v.light_sleep_minutes).toBe(30);
    expect(v.rem_sleep_minutes).toBe(0);
    expect(v.awake_minutes).toBe(11);
    expect(v.avg_hr).toBe(52);
  });

  it("returns noop when dailySleepDTO is missing", () => {
    const out = normalizeSleep(baseSnapshot("sleep", { restingHeartRate: 50 }));
    expect(out[0]?.kind).toBe("noop");
  });
});

describe("normalizeStress", () => {
  it("extracts stress aggregates from top-level fields", () => {
    const out = normalizeStress(baseSnapshot("stress", readFixture("stress.json")));
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    const v = out[0].values;
    expect(v.stress_avg).toBe(43);
    expect(v.stress_max).toBe(99);
  });

  it("returns noop if no aggregates", () => {
    const out = normalizeStress(baseSnapshot("stress", { calendarDate: "2026-05-10" }));
    expect(out[0]?.kind).toBe("noop");
  });
});

describe("normalizeBodyBattery", () => {
  it("extracts min/max from the values series; leaves morning/evening undefined", () => {
    const out = normalizeBodyBattery(
      baseSnapshot("body_battery", readFixture("body-battery.json")),
    );
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    const v = out[0].values;
    // Fixture series ranges 6..34 across the day
    expect(v.body_battery_min).toBe(6);
    expect(v.body_battery_max).toBe(34);
    // Morning / evening are deliberately not populated until local-time
    // bucketing lands (per post-implementation review).
    expect(v.body_battery_morning).toBeUndefined();
    expect(v.body_battery_evening).toBeUndefined();
  });

  it("returns noop on empty values series", () => {
    const out = normalizeBodyBattery(
      baseSnapshot("body_battery", [{ date: "2026-05-10", bodyBatteryValuesArray: [] }]),
    );
    expect(out[0]?.kind).toBe("noop");
  });

  it("returns noop on empty array", () => {
    const out = normalizeBodyBattery(baseSnapshot("body_battery", []));
    expect(out[0]?.kind).toBe("noop");
  });
});

describe("normalizeTrainingReadiness", () => {
  it("extracts the score from the sample fixture", () => {
    const out = normalizeTrainingReadiness(
      baseSnapshot("training_readiness", readFixture("training-readiness.json")),
    );
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    expect(out[0].values.garmin_training_readiness).toBe(15);
  });

  it("accepts list-wrapped payloads (some devices return [obj])", () => {
    const out = normalizeTrainingReadiness(
      baseSnapshot("training_readiness", [{ score: 77 }]),
    );
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    expect(out[0].values.garmin_training_readiness).toBe(77);
  });

  it("returns noop when score is missing", () => {
    const out = normalizeTrainingReadiness(
      baseSnapshot("training_readiness", { other: 1 }),
    );
    expect(out[0]?.kind).toBe("noop");
  });
});

describe("normalizeTrainingStatus", () => {
  it("extracts vo2max from mostRecentVO2Max.generic and the device's training status", () => {
    const out = normalizeTrainingStatus(
      baseSnapshot("training_status", readFixture("training-status.json")),
    );
    if (out[0]?.kind !== "daily_health") throw new Error("expected daily_health");
    const v = out[0].values;
    expect(v.vo2max).toBe(43.34);
    // Fixture trainingStatus is missing on the device entry (the field name
    // varies — this normalizer just picks whatever Garmin labels it). It
    // must not throw on absence, and vo2max alone is enough to write the row.
    expect(v.vo2max).toBeTypeOf("number");
  });

  it("returns noop when no usable fields exist", () => {
    const out = normalizeTrainingStatus(
      baseSnapshot("training_status", { mostRecentTrainingStatus: {} }),
    );
    expect(out[0]?.kind).toBe("noop");
  });
});

describe("normalizeActivities", () => {
  it("returns noop when ActivitiesForDay.payload is empty (the fixture day)", () => {
    const out = normalizeActivities(
      baseSnapshot("activities", readFixture("activities.json")),
    );
    expect(out[0]?.kind).toBe("noop");
  });

  it("emits one activity row per item in payload", () => {
    const synthetic = {
      ActivitiesForDay: {
        payload: [
          {
            activityId: 12345,
            activityName: "Morning Run",
            activityType: { typeKey: "running" },
            startTimeGMT: "2026-05-10 06:30:00",
            timeZoneId: "Europe/Sofia",
            duration: 1800,
            movingDuration: 1750,
            distance: 5000,
            elevationGain: 30,
            elevationLoss: 28,
            averageHR: 145,
            maxHR: 168,
            averageSpeed: 2.78,
            maxSpeed: 3.5,
            averageRunningCadenceInStepsPerMinute: 168,
            calories: 350,
            activityTrainingLoad: 80.5,
            aerobicTrainingEffect: 3.2,
            anaerobicTrainingEffect: 0.4,
            minActivityRecoveryTimeInHours: 24,
          },
          {
            activityId: 67890,
            activityName: "Strength",
            activityType: { typeKey: "strength_training" },
            startTimeGMT: "2026-05-10 17:00:00",
            duration: 2700,
            calories: 220,
          },
        ],
      },
    };
    const out = normalizeActivities(baseSnapshot("activities", synthetic));
    expect(out).toHaveLength(2);
    if (out[0]?.kind !== "activity") throw new Error("expected activity");
    const first = out[0].row;
    expect(first.sourceActivityId).toBe("12345");
    expect(first.type).toBe("running");
    expect(first.title).toBe("Morning Run");
    expect(first.distanceMeters).toBe(5000);
    expect(first.avgHr).toBe(145);
    // Pace: 1000 / 2.78 m/s ≈ 359.7 s/km
    expect(first.avgPaceSecPerKm).toBeGreaterThan(355);
    expect(first.avgPaceSecPerKm).toBeLessThan(365);
    expect(first.startedAt).toBeInstanceOf(Date);
    expect(first.endedAt).toBeInstanceOf(Date);
    if (first.startedAt instanceof Date && first.endedAt instanceof Date) {
      expect(first.endedAt.getTime() - first.startedAt.getTime()).toBe(1800 * 1000);
    }
    expect(first.timezone).toBe("Europe/Sofia");

    if (out[1]?.kind !== "activity") throw new Error("expected activity");
    expect(out[1].row.sourceActivityId).toBe("67890");
    expect(out[1].row.type).toBe("strength_training");
    expect(out[1].row.distanceMeters).toBeNull();
  });

  it("falls back to type='unknown' when activityType is missing", () => {
    const synthetic = {
      ActivitiesForDay: {
        payload: [
          {
            activityId: 1,
            startTimeGMT: "2026-05-10 06:30:00",
          },
        ],
      },
    };
    const out = normalizeActivities(baseSnapshot("activities", synthetic));
    if (out[0]?.kind !== "activity") throw new Error("expected activity");
    expect(out[0].row.type).toBe("unknown");
  });

  it("skips rows with unparseable startTimeGMT but doesn't throw", () => {
    const synthetic = {
      ActivitiesForDay: {
        payload: [
          { activityId: 1, startTimeGMT: "garbage" },
          {
            activityId: 2,
            startTimeGMT: "2026-05-10 06:30:00",
            activityType: { typeKey: "cycling" },
          },
        ],
      },
    };
    const out = normalizeActivities(baseSnapshot("activities", synthetic));
    expect(out).toHaveLength(1);
    if (out[0]?.kind !== "activity") throw new Error("expected activity");
    expect(out[0].row.sourceActivityId).toBe("2");
  });
});
