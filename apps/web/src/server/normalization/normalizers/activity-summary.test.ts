import { describe, expect, it } from "vitest";

import type { SnapshotInput } from "../types";
import { normalizeActivitySummary } from "./activity-summary";

const baseSnapshot = (payload: unknown): SnapshotInput => ({
  id: "snap-1",
  userId: "user-1",
  source: "python-garminconnect",
  dataType: "activity_summary",
  snapshotDate: "2026-05-08",
  externalId: "22804360750",
  payload,
  fetchedAt: new Date("2026-05-10T12:00:00Z"),
});

describe("normalizeActivitySummary", () => {
  it("emits an activity row keyed by source_activity_id with rich summaryDTO fields", () => {
    const result = normalizeActivitySummary(
      baseSnapshot({
        activityId: 22804360750,
        activityName: "Treadmill Run",
        activityType: { typeKey: "treadmill_running" },
        timeZoneUnitDTO: { unitKey: "Europe/Sofia" },
        summaryDTO: {
          startTimeGMT: "2026-05-08T05:20:04.0",
          duration: 833.03,
          movingDuration: 831.4,
          distance: 2042.8,
          averageHR: 110,
          maxHR: 117,
          averagePower: 340,
          maxPower: 403,
          averageRunCadence: 152.9,
          calories: 116,
          activityTrainingLoad: 5.47,
          aerobicTrainingEffect: 0.5,
          anaerobicTrainingEffect: 0,
          minActivityRecoveryTimeInHours: 1.5,
          averageSpeed: 2.45,
          maxSpeed: 2.6,
          elevationGain: 12,
          elevationLoss: 8,
        },
      }),
    );

    expect(result).toHaveLength(1);
    const out = result[0]!;
    expect(out.kind).toBe("activity");
    if (out.kind !== "activity") return;
    const r = out.row;
    expect(r.sourceActivityId).toBe("22804360750");
    expect(r.title).toBe("Treadmill Run");
    expect(r.type).toBe("treadmill_running");
    expect(r.timezone).toBe("Europe/Sofia");
    expect(r.maxHr).toBe(117);
    expect(r.avgHr).toBe(110);
    expect(r.avgPower).toBe(340);
    expect(r.maxPower).toBe(403);
    expect(r.avgCadence).toBeCloseTo(152.9, 1);
    expect(r.trainingLoad).toBeCloseTo(5.47, 2);
    expect(r.aerobicTrainingEffect).toBe(0.5);
    expect(r.anaerobicTrainingEffect).toBe(0);
    expect(r.recoveryTimeHours).toBe(1.5);
    expect(r.elevationGainMeters).toBe(12);
    // 1000 / 2.45 ≈ 408 sec/km, within plausible bounds.
    expect(r.avgPaceSecPerKm).toBeGreaterThan(120);
    expect(r.avgPaceSecPerKm).toBeLessThan(1800);
  });

  it("falls back to averageBikeCadence when averageRunCadence is absent", () => {
    const result = normalizeActivitySummary(
      baseSnapshot({
        activityId: "bike-1",
        activityType: { typeKey: "cycling" },
        summaryDTO: {
          startTimeGMT: "2026-05-08T05:20:04.0",
          duration: 100,
          averageBikeCadence: 88,
        },
      }),
    );
    if (result[0]!.kind !== "activity") throw new Error("expected activity");
    expect(result[0]!.row.avgCadence).toBe(88);
  });

  it("returns noop when activityId is missing — without it the upsert can't dedupe", () => {
    const result = normalizeActivitySummary(
      baseSnapshot({ activityType: { typeKey: "running" }, summaryDTO: {} }),
    );
    expect(result).toHaveLength(1);
    expect(result[0]!.kind).toBe("noop");
    if (result[0]!.kind !== "noop") return;
    expect(result[0]!.reason).toMatch(/missing activityId/);
  });

  it("rejects pace values outside the plausible human band", () => {
    // averageSpeed = 100 m/s → pace 10 sec/km — implausible, should drop.
    const result = normalizeActivitySummary(
      baseSnapshot({
        activityId: "fast-1",
        activityType: { typeKey: "running" },
        summaryDTO: {
          startTimeGMT: "2026-05-08T05:20:04.0",
          duration: 100,
          averageSpeed: 100,
        },
      }),
    );
    if (result[0]!.kind !== "activity") throw new Error("expected activity");
    expect(result[0]!.row.avgPaceSecPerKm).toBeNull();
  });

  it("returns noop on a non-object payload (Garmin shape change defense)", () => {
    const result = normalizeActivitySummary(baseSnapshot("not-json-object"));
    expect(result[0]!.kind).toBe("noop");
  });
});
