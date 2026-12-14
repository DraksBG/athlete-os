import { describe, it, expect } from "vitest";

import { paceVsHr, type ActivityRow } from "./running";

function run(p: Partial<ActivityRow>): ActivityRow {
  return {
    startedAt: new Date("2026-05-10T08:00:00Z"),
    type: "running",
    trainingLoad: null,
    distanceMeters: 5000,
    durationSeconds: 1500,
    aerobicTrainingEffect: null,
    avgPaceSecPerKm: 300, // 5:00/km
    avgHr: 150,
    ...p,
  };
}

describe("paceVsHr", () => {
  it("returns null when no qualifying activities", () => {
    const result = paceVsHr([]);
    expect(result.medianMetersPerMinutePerBpm).toBeNull();
    expect(result.nQualifyingRuns).toBe(0);
  });

  it("excludes non-run types (allowlist)", () => {
    const result = paceVsHr([
      run({ type: "strength_training" }),
      run({ type: "cycling" }),
      run({ type: "walking" }),
      run({ type: "hiking" }),
    ]);
    expect(result.nQualifyingRuns).toBe(0);
    expect(result.medianMetersPerMinutePerBpm).toBeNull();
  });

  it("includes all canonical run subtypes", () => {
    const result = paceVsHr([
      run({ type: "running" }),
      run({ type: "treadmill_running" }),
      run({ type: "trail_running" }),
      run({ type: "track_running" }),
      run({ type: "obstacle_run" }),
    ]);
    expect(result.nQualifyingRuns).toBe(5);
  });

  it("filters out runs shorter than 20 min AND less than 3 km", () => {
    // 15-min, 2.5km → excluded. 20-min, 1km → included (≥20 min triggers).
    // 5-min, 5km → included (≥3km triggers).
    const result = paceVsHr([
      run({ durationSeconds: 900, distanceMeters: 2500 }), // out
      run({ durationSeconds: 1200, distanceMeters: 1000 }), // in (≥20min)
      run({ durationSeconds: 300, distanceMeters: 5000 }), // in (≥3km)
    ]);
    expect(result.nQualifyingRuns).toBe(2);
  });

  it("excludes runs with missing pace or hr or hr<=0", () => {
    const result = paceVsHr([
      run({ avgPaceSecPerKm: null }),
      run({ avgHr: null }),
      run({ avgHr: 0 }),
      run({ avgPaceSecPerKm: 0 }),
    ]);
    expect(result.nQualifyingRuns).toBe(0);
  });

  it("computes median meters-per-minute-per-bpm (higher = better aerobic fitness)", () => {
    // pace=300 sec/km → 1000m / 5min = 200 m/min. avgHr=150 → 200/150 = 1.333...
    // pace=240 sec/km → 1000m / 4min = 250 m/min. avgHr=150 → 250/150 = 1.666...
    // pace=360 sec/km → 1000m / 6min = 166.67 m/min. avgHr=150 → 1.111...
    // Median of three = 1.333... (the middle value).
    const result = paceVsHr([
      run({ avgPaceSecPerKm: 300, avgHr: 150 }),
      run({ avgPaceSecPerKm: 240, avgHr: 150 }),
      run({ avgPaceSecPerKm: 360, avgHr: 150 }),
    ]);
    expect(result.nQualifyingRuns).toBe(3);
    expect(result.medianMetersPerMinutePerBpm).toBeCloseTo(200 / 150, 5);
  });

  it("returns the mean of two middle values for even n", () => {
    // Two qualifying runs: 200/150 and 250/150 → median = ((200+250)/2)/150
    const result = paceVsHr([
      run({ avgPaceSecPerKm: 300, avgHr: 150 }),
      run({ avgPaceSecPerKm: 240, avgHr: 150 }),
    ]);
    expect(result.nQualifyingRuns).toBe(2);
    expect(result.medianMetersPerMinutePerBpm).toBeCloseTo((200 / 150 + 250 / 150) / 2, 5);
  });
});
