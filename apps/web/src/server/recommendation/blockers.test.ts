import { describe, expect, it } from "vitest";

import { evaluateBlockers, type BlockerInputs } from "./blockers";

const greenInputs: BlockerInputs = {
  readiness: {
    hrv: { deltaPercent: 5 },
    rhr: { deltaPercent: -5 },
    sleep: { debtMinutes: -30 },
    acwr: 1.0,
    hardDayCountIn7d: 1,
    checkin: { fatigue: 3, soreness: 2, motivation: 9, mood: 9 },
    stressScore: 20,
  },
  recentDays: [
    { date: "2026-05-09", hrvDeltaPercent: 5, isHardDay: false },
    { date: "2026-05-08", hrvDeltaPercent: 3, isHardDay: false },
    { date: "2026-05-07", hrvDeltaPercent: 4, isHardDay: false },
  ],
  checkinFlags: { illnessSymptoms: false, painScore: 0 },
};

describe("evaluateBlockers — happy path", () => {
  it("returns no blockers + risk='low' for a fully green day", () => {
    const r = evaluateBlockers(greenInputs);
    expect(r.blockers).toHaveLength(0);
    expect(r.riskLevel).toBe("low");
    expect(r.hardTrainingBlocked).toBe(false);
    expect(r.manualReviewRequired).toBe(false);
  });
});

describe("health blockers (§18.3)", () => {
  it("illness_symptoms = true → blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      checkinFlags: { illnessSymptoms: true, painScore: 0 },
    });
    expect(r.blockers.some((b) => b.key === "illness_symptoms")).toBe(true);
    expect(r.hardTrainingBlocked).toBe(true);
    expect(r.riskLevel).toBe("medium");
  });

  it("pain_score >= 6 → blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      checkinFlags: { illnessSymptoms: false, painScore: 7 },
    });
    expect(r.blockers.some((b) => b.key === "high_pain")).toBe(true);
    expect(r.hardTrainingBlocked).toBe(true);
  });

  it("pain_score < 6 → no blocker", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      checkinFlags: { illnessSymptoms: false, painScore: 5 },
    });
    expect(r.blockers.some((b) => b.key === "high_pain")).toBe(false);
  });

  it("HRV suppressed 3 days → blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, hrv: { deltaPercent: -15 } },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: -12, isHardDay: false },
        { date: "2026-05-08", hrvDeltaPercent: -11, isHardDay: false },
      ],
    });
    expect(r.blockers.some((b) => b.key === "hrv_suppressed_3d")).toBe(true);
  });

  it("HRV suppressed only 2 days → no 3-day blocker", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, hrv: { deltaPercent: -15 } },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: -12, isHardDay: false },
        { date: "2026-05-08", hrvDeltaPercent: 5, isHardDay: false }, // breaks streak
      ],
    });
    expect(r.blockers.some((b) => b.key === "hrv_suppressed_3d")).toBe(false);
  });

  it("HRV history with insufficient data (only today) → no blocker", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, hrv: { deltaPercent: -15 } },
      recentDays: [],
    });
    expect(r.blockers.some((b) => b.key === "hrv_suppressed_3d")).toBe(false);
  });

  it("HRV today missing but prior 3 days suppressed → blocker fires (post-impl SHOULD-FIX #3)", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, hrv: { deltaPercent: null } },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: -15, isHardDay: false },
        { date: "2026-05-08", hrvDeltaPercent: -12, isHardDay: false },
        { date: "2026-05-07", hrvDeltaPercent: -11, isHardDay: false },
      ],
    });
    expect(r.blockers.some((b) => b.key === "hrv_suppressed_3d")).toBe(true);
  });

  it("HRV: skips null-day in series and uses next non-null", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, hrv: { deltaPercent: -12 } },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: null, isHardDay: false }, // skipped
        { date: "2026-05-08", hrvDeltaPercent: -11, isHardDay: false },
        { date: "2026-05-07", hrvDeltaPercent: -13, isHardDay: false },
      ],
    });
    // Three non-null values [-12, -11, -13] all suppressed → blocker fires
    expect(r.blockers.some((b) => b.key === "hrv_suppressed_3d")).toBe(true);
  });

  it("RHR +8% or more → blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, rhr: { deltaPercent: 10 } },
    });
    expect(r.blockers.some((b) => b.key === "rhr_elevated")).toBe(true);
  });

  it("Sleep debt >= 90 min → blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, sleep: { debtMinutes: 100 } },
    });
    expect(r.blockers.some((b) => b.key === "sleep_very_poor")).toBe(true);
  });
});

describe("performance blockers", () => {
  it("yesterday hard + today recovery KNOWN bad → blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: {
        ...greenInputs.readiness,
        hrv: { deltaPercent: -5 }, // hrvBad
      },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: -5, isHardDay: true },
      ],
    });
    expect(r.blockers.some((b) => b.key === "previous_day_hard_no_recovery")).toBe(true);
  });

  it("yesterday hard + today recovery missing → does NOT block (manual review path)", () => {
    // Per post-impl SHOULD-FIX #2: missing recovery shouldn't burn the day;
    // the data-quality blocker handles "can't compute confidently".
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: {
        ...greenInputs.readiness,
        hrv: { deltaPercent: null },
        rhr: { deltaPercent: null },
        sleep: { debtMinutes: null },
      },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: null, isHardDay: true },
      ],
    });
    expect(r.blockers.some((b) => b.key === "previous_day_hard_no_recovery")).toBe(false);
  });

  it("yesterday hard + all known-recovery signals green → no blocker", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: {
        ...greenInputs.readiness,
        hrv: { deltaPercent: 3 },
        rhr: { deltaPercent: 0 },
        sleep: { debtMinutes: 0 },
      },
      recentDays: [
        { date: "2026-05-09", hrvDeltaPercent: 0, isHardDay: true },
      ],
    });
    expect(r.blockers.some((b) => b.key === "previous_day_hard_no_recovery")).toBe(false);
  });

  it("acwr >= 1.5 → acute_load_spike blocker fires", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, acwr: 1.6 },
    });
    expect(r.blockers.some((b) => b.key === "acute_load_spike")).toBe(true);
  });

  it("acwr 1.4 → no spike", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, acwr: 1.4 },
    });
    expect(r.blockers.some((b) => b.key === "acute_load_spike")).toBe(false);
  });
});

describe("data-quality blocker + manual-review semantics", () => {
  it("low coverage → low_data_quality blocker + manualReviewRequired", () => {
    const r = evaluateBlockers({
      readiness: {
        hrv: { deltaPercent: 5 }, // coverage = 0.20 (< 0.40 floor)
        rhr: { deltaPercent: null },
        sleep: { debtMinutes: null },
        acwr: null,
        hardDayCountIn7d: null,
        checkin: null,
        stressScore: null,
      },
      recentDays: [],
      checkinFlags: null,
    });
    expect(r.blockers.some((b) => b.key === "low_data_quality")).toBe(true);
    expect(r.manualReviewRequired).toBe(true);
    // hardTrainingBlocked is data-quality-only so it should be false
    expect(r.hardTrainingBlocked).toBe(false);
  });

  it("low_data_quality blocker has hard:false (post-impl MUST-FIX #1)", () => {
    const r = evaluateBlockers({
      readiness: {
        hrv: { deltaPercent: 5 },
        rhr: { deltaPercent: null },
        sleep: { debtMinutes: null },
        acwr: null,
        hardDayCountIn7d: null,
        checkin: null,
        stressScore: null,
      },
      recentDays: [],
      checkinFlags: null,
    });
    const dq = r.blockers.find((b) => b.key === "low_data_quality")!;
    expect(dq.hard).toBe(false);
    // Internal-consistency: hardTrainingBlocked == blockers.some(b => b.hard)
    expect(r.hardTrainingBlocked).toBe(r.blockers.some((b) => b.hard));
  });

  it("data-quality blocker alone does NOT block hard training (manual review path)", () => {
    const r = evaluateBlockers({
      readiness: {
        hrv: { deltaPercent: 5 },
        rhr: { deltaPercent: null },
        sleep: { debtMinutes: null },
        acwr: null,
        hardDayCountIn7d: null,
        checkin: null,
        stressScore: null,
      },
      recentDays: [],
      checkinFlags: null,
    });
    expect(r.hardTrainingBlocked).toBe(false);
    expect(r.manualReviewRequired).toBe(true);
  });

  it("uses readinessResult.signalCoverage when provided", () => {
    const r = evaluateBlockers({
      readiness: {
        hrv: { deltaPercent: 5 },
        rhr: { deltaPercent: 5 },
        sleep: { debtMinutes: 5 },
        acwr: 1.0,
        hardDayCountIn7d: 1,
        checkin: { fatigue: 3, soreness: 3, motivation: 8, mood: 8 },
        stressScore: 20,
      },
      readinessResult: {
        // pretend coverage was computed elsewhere as low
        score: 80,
        zone: "good",
        rawZone: "prime",
        confidence: "low",
        signalCoverage: 0.2,
        signals: [],
      },
      recentDays: [],
      checkinFlags: { illnessSymptoms: false, painScore: 0 },
    });
    expect(r.blockers.some((b) => b.key === "low_data_quality")).toBe(true);
  });
});

describe("risk-level aggregation", () => {
  it("2 health blockers → high risk", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: {
        ...greenInputs.readiness,
        rhr: { deltaPercent: 12 }, // health
        sleep: { debtMinutes: 120 }, // health
      },
    });
    expect(r.riskLevel).toBe("high");
  });

  it("1 health + 1 performance → high risk", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: {
        ...greenInputs.readiness,
        rhr: { deltaPercent: 12 }, // health
        acwr: 1.6, // performance
      },
    });
    expect(r.riskLevel).toBe("high");
  });

  it("1 performance only → medium risk", () => {
    const r = evaluateBlockers({
      ...greenInputs,
      readiness: { ...greenInputs.readiness, acwr: 1.6 },
    });
    expect(r.riskLevel).toBe("medium");
  });

  it("no blockers → low risk", () => {
    const r = evaluateBlockers(greenInputs);
    expect(r.riskLevel).toBe("low");
  });
});

describe("NaN/Infinity safety", () => {
  it("treats NaN inputs as missing for blocker checks", () => {
    const r = evaluateBlockers({
      readiness: {
        hrv: { deltaPercent: NaN },
        rhr: { deltaPercent: NaN },
        sleep: { debtMinutes: NaN },
        acwr: NaN,
        hardDayCountIn7d: NaN,
        checkin: null,
        stressScore: NaN,
      },
      recentDays: [],
      checkinFlags: { illnessSymptoms: false, painScore: NaN },
    });
    // No physiological blockers (all NaN); but coverage = 0 < 0.4 → low_data_quality.
    expect(r.blockers.some((b) => b.key === "low_data_quality")).toBe(true);
    expect(r.blockers.every((b) => b.key === "low_data_quality")).toBe(true);
    expect(r.manualReviewRequired).toBe(true);
  });
});
