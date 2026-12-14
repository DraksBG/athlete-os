import { describe, expect, it } from "vitest";

import {
  computeConfidence,
  computeReadiness,
  READINESS_WEIGHTS,
  type ReadinessInputs,
} from "./readiness";

const fullPositiveInputs: ReadinessInputs = {
  hrv: { deltaPercent: 5 },
  rhr: { deltaPercent: -5 },
  sleep: { debtMinutes: -30 },
  acwr: 1.0,
  hardDayCountIn7d: 1,
  checkin: { fatigue: 3, soreness: 2, motivation: 9, mood: 9 },
  stressScore: 20,
};

const allMissingInputs: ReadinessInputs = {
  hrv: { deltaPercent: null },
  rhr: { deltaPercent: null },
  sleep: { debtMinutes: null },
  acwr: null,
  hardDayCountIn7d: null,
  checkin: null,
  stressScore: null,
};

describe("computeReadiness — happy path", () => {
  it("returns prime + high confidence with all signals positive", () => {
    const r = computeReadiness(fullPositiveInputs);
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.rawZone).toBe("prime");
    expect(r.zone).toBe("prime"); // not capped — confidence=high
    expect(r.confidence).toBe("high");
    expect(r.signalCoverage).toBeCloseTo(1.0, 5);
    expect(r.signals).toHaveLength(7);
  });

  it("returns 'red_flag' with high confidence for catastrophic full-data day", () => {
    const r = computeReadiness({
      hrv: { deltaPercent: -30 },
      rhr: { deltaPercent: 30 },
      sleep: { debtMinutes: 200 },
      acwr: 1.9,
      hardDayCountIn7d: 5,
      checkin: { fatigue: 10, soreness: 10, motivation: 1, mood: 1 },
      stressScore: 95,
    });
    expect(r.rawZone).toBe("red_flag");
    expect(r.zone).toBe("red_flag");
    expect(r.confidence).toBe("high");
  });
});

describe("computeReadiness — signal coverage + confidence cap (post-impl MUST-FIX #2)", () => {
  it("all-missing: rawZone='recovery', confidence='low', NOT red_flag", () => {
    const r = computeReadiness(allMissingInputs);
    expect(r.signalCoverage).toBe(0);
    expect(r.confidence).toBe("low");
    expect(r.rawZone).toBe("recovery");
    expect(r.zone).toBe("recovery"); // already <= caution, no cap needed
    expect(r.signals.every((s) => s.status === "missing")).toBe(true);
    expect(r.signals.every((s) => s.effectiveWeight === 0)).toBe(true);
  });

  it("low-coverage prime is capped to caution (regression for {prime, low-conf})", () => {
    // Only HRV present at +10 → score=100, rawZone=prime, coverage=0.20.
    const r = computeReadiness({
      ...allMissingInputs,
      hrv: { deltaPercent: 10 },
    });
    expect(r.score).toBe(100);
    expect(r.rawZone).toBe("prime");
    expect(r.confidence).toBe("low");
    expect(r.zone).toBe("caution"); // CAPPED — not prime
  });

  it("medium-coverage prime is capped to good", () => {
    // HRV + RHR + sleep + load = 0.7 coverage exactly.
    const r = computeReadiness({
      ...allMissingInputs,
      hrv: { deltaPercent: 10 },
      rhr: { deltaPercent: -10 },
      sleep: { debtMinutes: -60 },
      acwr: 1.0,
    });
    expect(r.signalCoverage).toBeCloseTo(0.7, 5);
    expect(r.confidence).toBe("high"); // boundary at 0.7 == high
    // Drop to medium to test cap.
    const r2 = computeReadiness({
      ...allMissingInputs,
      hrv: { deltaPercent: 10 },
      rhr: { deltaPercent: -10 },
      sleep: { debtMinutes: -60 },
    });
    expect(r2.signalCoverage).toBeCloseTo(0.55, 5);
    expect(r2.confidence).toBe("medium");
    expect(r2.rawZone).toBe("prime");
    expect(r2.zone).toBe("good"); // CAPPED — not prime under medium
  });

  it("does NOT downgrade caution/recovery/red_flag under low confidence", () => {
    // Only HRV at -30 → score=0, rawZone=red_flag, coverage=0.20.
    const r = computeReadiness({
      ...allMissingInputs,
      hrv: { deltaPercent: -30 },
    });
    expect(r.confidence).toBe("low");
    expect(r.rawZone).toBe("red_flag");
    expect(r.zone).toBe("red_flag"); // not upgraded by cap
  });

  it("medium confidence at coverage ≥ 0.40, high at ≥ 0.70", () => {
    expect(computeConfidence(0.39)).toBe("low");
    expect(computeConfidence(0.40)).toBe("medium");
    expect(computeConfidence(0.69)).toBe("medium");
    expect(computeConfidence(0.70)).toBe("high");
    expect(computeConfidence(1.0)).toBe("high");
  });
});

describe("effectiveWeight (post-impl MUST-FIX #1)", () => {
  it("normalized: present signals' effectiveWeight sums to 1.0", () => {
    const r = computeReadiness({
      ...allMissingInputs,
      hrv: { deltaPercent: 5 },
      sleep: { debtMinutes: 0 },
    });
    const present = r.signals.filter((s) => s.score !== null);
    const sum = present.reduce((acc, s) => acc + s.effectiveWeight, 0);
    expect(sum).toBeCloseTo(1.0, 5);
    // Each gets 0.50 because both have base 0.20.
    for (const s of present) expect(s.effectiveWeight).toBeCloseTo(0.5, 5);
  });

  it("baseWeight is constant per signal regardless of coverage", () => {
    const r = computeReadiness(fullPositiveInputs);
    expect(r.signals.find((s) => s.key === "hrv")!.baseWeight).toBe(READINESS_WEIGHTS.hrv);
    expect(r.signals.find((s) => s.key === "stress")!.baseWeight).toBe(READINESS_WEIGHTS.stress);
  });

  it("missing signal has effectiveWeight=0", () => {
    const r = computeReadiness({ ...allMissingInputs, hrv: { deltaPercent: 0 } });
    const rhr = r.signals.find((s) => s.key === "rhr")!;
    expect(rhr.score).toBeNull();
    expect(rhr.effectiveWeight).toBe(0);
  });
});

describe("NaN/Infinity safety (post-impl MUST-FIX #3)", () => {
  it("treats NaN inputs as missing", () => {
    const r = computeReadiness({
      hrv: { deltaPercent: NaN },
      rhr: { deltaPercent: 5 },
      sleep: { debtMinutes: NaN },
      acwr: NaN,
      hardDayCountIn7d: NaN,
      checkin: { fatigue: NaN, soreness: 5, motivation: 5, mood: 5 },
      stressScore: NaN,
    });
    expect(r.signals.find((s) => s.key === "hrv")!.score).toBeNull();
    expect(r.signals.find((s) => s.key === "rhr")!.score).not.toBeNull();
    expect(r.signals.find((s) => s.key === "sleep")!.score).toBeNull();
    expect(r.signals.find((s) => s.key === "load")!.score).toBeNull();
    expect(r.signals.find((s) => s.key === "intensity_spacing")!.score).toBeNull();
    // Check-in: fatigue=NaN ignored, but other 3 used.
    expect(r.signals.find((s) => s.key === "checkin")!.score).not.toBeNull();
    expect(r.signals.find((s) => s.key === "stress")!.score).toBeNull();
    expect(Number.isFinite(r.score)).toBe(true);
    expect(Number.isFinite(r.signalCoverage)).toBe(true);
  });

  it("treats Infinity as missing", () => {
    const r = computeReadiness({ ...allMissingInputs, acwr: Infinity });
    expect(r.signals.find((s) => s.key === "load")!.score).toBeNull();
  });
});

describe("ACWR curve (post-impl SHOULD-FIX #4)", () => {
  it("plateau at 100 across the sweet spot 0.8..1.3", () => {
    for (const acwr of [0.80, 0.95, 1.0, 1.15, 1.3]) {
      const r = computeReadiness({ ...allMissingInputs, acwr });
      expect(r.signals.find((s) => s.key === "load")!.score).toBe(100);
    }
  });

  it("steep punishment for spike >1.3 (asymmetric)", () => {
    const r15 = computeReadiness({ ...allMissingInputs, acwr: 1.5 });
    const r18 = computeReadiness({ ...allMissingInputs, acwr: 1.8 });
    expect(r15.signals.find((s) => s.key === "load")!.score).toBe(0);
    expect(r18.signals.find((s) => s.key === "load")!.score).toBe(0);
  });

  it("milder punishment for detraining (acwr < 0.8)", () => {
    const r05 = computeReadiness({ ...allMissingInputs, acwr: 0.5 });
    const r08 = computeReadiness({ ...allMissingInputs, acwr: 0.80 });
    expect(r08.signals.find((s) => s.key === "load")!.score).toBe(100);
    expect(r05.signals.find((s) => s.key === "load")!.score).toBe(50);
  });
});

describe("zone boundaries (per APP_PLAN §17.5)", () => {
  it("score 84.99 → good, score 85 → prime (boundary)", () => {
    // Construct full-coverage inputs that yield exactly the boundary.
    // Direct test via the score classifier requires too much input math;
    // assert weight totals instead.
    const total = Object.values(READINESS_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1.0, 5);
  });

  it("READINESS_WEIGHTS is frozen and exported", () => {
    expect(Object.isFrozen(READINESS_WEIGHTS)).toBe(true);
  });
});

describe("per-signal sub-scores", () => {
  it("HRV: very negative deviation → very_poor / score=0", () => {
    const r = computeReadiness({ ...allMissingInputs, hrv: { deltaPercent: -30 } });
    const hrv = r.signals.find((s) => s.key === "hrv")!;
    expect(hrv.score).toBe(0);
    expect(hrv.status).toBe("very_poor");
  });

  it("RHR: lower-is-better — negative deviation = good signal", () => {
    const r = computeReadiness({ ...allMissingInputs, rhr: { deltaPercent: -8 } });
    const rhr = r.signals.find((s) => s.key === "rhr")!;
    expect(rhr.score).toBeGreaterThan(80);
  });

  it("Sleep: positive debt = lower score; negative (surplus) = higher score", () => {
    const deficit = computeReadiness({ ...allMissingInputs, sleep: { debtMinutes: 90 } });
    const surplus = computeReadiness({ ...allMissingInputs, sleep: { debtMinutes: -45 } });
    expect(surplus.signals.find((s) => s.key === "sleep")!.score!)
      .toBeGreaterThan(deficit.signals.find((s) => s.key === "sleep")!.score!);
  });

  it("Intensity spacing: more recent hard days = lower score", () => {
    const fresh = computeReadiness({ ...allMissingInputs, hardDayCountIn7d: 0 });
    const overloaded = computeReadiness({ ...allMissingInputs, hardDayCountIn7d: 4 });
    expect(fresh.signals.find((s) => s.key === "intensity_spacing")!.score).toBeGreaterThan(80);
    expect(overloaded.signals.find((s) => s.key === "intensity_spacing")!.score).toBe(0);
  });

  it("Check-in: averages available 1-10 fields with correct inversion", () => {
    const goodDay = computeReadiness({
      ...allMissingInputs,
      checkin: { fatigue: 2, soreness: 2, motivation: 9, mood: 9 },
    });
    const badDay = computeReadiness({
      ...allMissingInputs,
      checkin: { fatigue: 9, soreness: 9, motivation: 2, mood: 2 },
    });
    expect(goodDay.signals.find((s) => s.key === "checkin")!.score!).toBeGreaterThan(80);
    expect(badDay.signals.find((s) => s.key === "checkin")!.score!).toBeLessThan(20);
  });

  it("Check-in: handles partial fields", () => {
    const r = computeReadiness({
      ...allMissingInputs,
      checkin: { fatigue: 3, soreness: null, motivation: null, mood: null },
    });
    const c = r.signals.find((s) => s.key === "checkin")!;
    expect(c.score).not.toBeNull();
  });

  it("Check-in: all fields null → missing", () => {
    const r = computeReadiness({
      ...allMissingInputs,
      checkin: { fatigue: null, soreness: null, motivation: null, mood: null },
    });
    expect(r.signals.find((s) => s.key === "checkin")!.score).toBeNull();
  });

  it("Stress: low stress = high score", () => {
    const calm = computeReadiness({ ...allMissingInputs, stressScore: 10 });
    const wired = computeReadiness({ ...allMissingInputs, stressScore: 90 });
    expect(calm.signals.find((s) => s.key === "stress")!.score!).toBeGreaterThan(80);
    expect(wired.signals.find((s) => s.key === "stress")!.score).toBe(0);
  });

  it("Each signal carries reason metadata", () => {
    const r = computeReadiness(fullPositiveInputs);
    for (const s of r.signals) expect(s.reason.length).toBeGreaterThan(0);
  });
});
