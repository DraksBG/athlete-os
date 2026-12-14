import { describe, expect, it } from "vitest";

import {
  buildRecommendation,
  SESSION_TEMPLATE_BY_TYPE,
  type RecommendationInputs,
  type RecommendationType,
} from "./templates";
import type { ReadinessResult } from "./readiness";
import type { BlockerResult } from "./blockers";

function readiness(zone: ReadinessResult["zone"], opts?: Partial<ReadinessResult>): ReadinessResult {
  return {
    score: zone === "prime" ? 90 : zone === "good" ? 75 : zone === "caution" ? 62 : zone === "recovery" ? 48 : 30,
    zone,
    rawZone: zone,
    confidence: "high",
    signalCoverage: 1.0,
    signals: [
      { key: "hrv", score: 90, baseWeight: 0.20, effectiveWeight: 0.20, status: "great", reason: "HRV +5% vs baseline" },
      { key: "rhr", score: 80, baseWeight: 0.15, effectiveWeight: 0.15, status: "good", reason: "RHR -5% vs baseline" },
      { key: "sleep", score: 85, baseWeight: 0.20, effectiveWeight: 0.20, status: "great", reason: "sleep surplus 30 min" },
      { key: "load", score: 100, baseWeight: 0.15, effectiveWeight: 0.15, status: "great", reason: "acwr 1.0" },
      { key: "intensity_spacing", score: 100, baseWeight: 0.10, effectiveWeight: 0.10, status: "great", reason: "1 hard day in last 7" },
      { key: "checkin", score: 80, baseWeight: 0.10, effectiveWeight: 0.10, status: "great", reason: "subjective avg 8/10" },
      { key: "stress", score: 80, baseWeight: 0.10, effectiveWeight: 0.10, status: "great", reason: "stress 20/100" },
    ],
    ...opts,
  };
}

function blockers(opts?: Partial<BlockerResult>): BlockerResult {
  return {
    blockers: [],
    riskLevel: "low",
    hardTrainingBlocked: false,
    manualReviewRequired: false,
    ...opts,
  };
}

function inputs(zone: ReadinessResult["zone"], extra?: Partial<RecommendationInputs>): RecommendationInputs {
  return {
    readiness: readiness(zone),
    blockers: blockers(),
    daysSinceLastHardDay: 3,
    ...extra,
  };
}

describe("buildRecommendation — readiness-zone mapping (no blockers)", () => {
  it("prime + spaced rest → hard_run", () => {
    const r = buildRecommendation(inputs("prime", { daysSinceLastHardDay: 3 }));
    expect(r.type).toBe("hard_run");
    expect(r.sessionTitle).toMatch(/Hard/i);
    expect(r.sessionDetails.targetHrZone).toMatch(/Z3-Z4/);
  });

  it("prime + yesterday hard → progressive_run (spacing)", () => {
    const r = buildRecommendation(inputs("prime", { daysSinceLastHardDay: 1 }));
    expect(r.type).toBe("progressive_run");
  });

  it("good + 3+ days since hard → progressive_run", () => {
    const r = buildRecommendation(inputs("good", { daysSinceLastHardDay: 4 }));
    expect(r.type).toBe("progressive_run");
  });

  it("good + yesterday was long → easy_run", () => {
    const r = buildRecommendation(inputs("good", { yesterdayWasLongRun: true, daysSinceLastHardDay: 4 }));
    expect(r.type).toBe("easy_run");
  });

  it("caution → easy_run", () => {
    expect(buildRecommendation(inputs("caution")).type).toBe("easy_run");
  });

  it("recovery → recovery_run", () => {
    expect(buildRecommendation(inputs("recovery")).type).toBe("recovery_run");
  });

  it("red_flag with no blockers → rest", () => {
    expect(buildRecommendation(inputs("red_flag")).type).toBe("rest");
  });
});

describe("buildRecommendation — blocker-driven types (per pre-Phase-7 MUST-FIX #1)", () => {
  it("manualReviewRequired (data quality) → manual_review_needed", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({ manualReviewRequired: true, blockers: [
        { key: "low_data_quality", category: "data_quality", reason: "coverage 20%", hard: false },
      ] }),
    }));
    expect(r.type).toBe("manual_review_needed");
    expect(r.dataQualityWarnings).toContain("coverage 20%");
  });

  it("illness blocker → rest (NOT manual_review)", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "medium",
        blockers: [
          { key: "illness_symptoms", category: "health", reason: "user reported illness", hard: true },
        ],
      }),
    }));
    expect(r.type).toBe("rest");
    expect(r.cautionSignals).toContain("user reported illness");
  });

  it("high_pain blocker → rest", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "medium",
        blockers: [
          { key: "high_pain", category: "health", reason: "pain 7/10 (>= 6)", hard: true },
        ],
      }),
    }));
    expect(r.type).toBe("rest");
  });

  it("acute_load_spike (high risk, no illness) → recovery_run", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "high",
        blockers: [
          { key: "acute_load_spike", category: "performance", reason: "acwr 1.6", hard: true },
          { key: "rhr_elevated", category: "health", reason: "RHR +12%", hard: true },
        ],
      }),
    }));
    expect(r.type).toBe("recovery_run");
  });

  it("sleep_very_poor alone (medium) → easy_run", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "medium",
        blockers: [
          { key: "sleep_very_poor", category: "health", reason: "sleep deficit 100 min", hard: true },
        ],
      }),
    }));
    expect(r.type).toBe("easy_run");
  });

  it("red_flag readiness + non-illness blocker → rest (post-impl MUST-FIX #1)", () => {
    const r = buildRecommendation(inputs("red_flag", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "high",
        blockers: [
          { key: "rhr_elevated", category: "health", reason: "RHR +15%", hard: true },
        ],
      }),
    }));
    expect(r.type).toBe("rest");
  });

  it("non-red-flag + high risk + non-illness blocker → recovery_run", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "high",
        blockers: [
          { key: "acute_load_spike", category: "performance", reason: "acwr 1.6", hard: true },
          { key: "rhr_elevated", category: "health", reason: "RHR +12%", hard: true },
        ],
      }),
    }));
    expect(r.type).toBe("recovery_run");
  });
});

describe("manual_review_needed confidence (post-impl SHOULD-FIX #2)", () => {
  it("forces confidence='low' regardless of readiness.confidence", () => {
    const r = buildRecommendation({
      ...inputs("good"),
      readiness: { ...readiness("good"), confidence: "high" },
      blockers: blockers({ manualReviewRequired: true, blockers: [
        { key: "low_data_quality", category: "data_quality", reason: "coverage 20%", hard: false },
      ] }),
    });
    expect(r.type).toBe("manual_review_needed");
    expect(r.confidence).toBe("low");
  });
});

describe("session template completeness", () => {
  it("every RecommendationType has a defined template", () => {
    const types: RecommendationType[] = [
      "hard_run", "easy_run", "long_run", "progressive_run", "recovery_run",
      "strength_progression", "strength_maintenance", "mobility", "walk",
      "rest", "deload", "manual_review_needed",
    ];
    for (const t of types) {
      const tpl = SESSION_TEMPLATE_BY_TYPE[t];
      expect(tpl).toBeDefined();
      expect(tpl.title.length).toBeGreaterThan(0);
    }
  });

  it("rest has duration 0", () => {
    const r = buildRecommendation(inputs("red_flag"));
    expect(r.type).toBe("rest");
    expect(r.sessionDetails.durationMinutes).toBe(0);
  });

  it("manual_review_needed has duration null", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({ manualReviewRequired: true, blockers: [
        { key: "low_data_quality", category: "data_quality", reason: "coverage 20%", hard: false },
      ] }),
    }));
    expect(r.sessionDetails.durationMinutes).toBeNull();
  });
});

describe("reasons + signal aggregation", () => {
  it("includes readiness summary as first deterministic reason", () => {
    const r = buildRecommendation(inputs("prime"));
    expect(r.deterministicReasons[0]).toMatch(/readiness \d+\/100 → prime/);
  });

  it("blocker reasons feed both deterministicReasons and cautionSignals", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({
        hardTrainingBlocked: true,
        riskLevel: "medium",
        blockers: [
          { key: "rhr_elevated", category: "health", reason: "RHR +12%", hard: true },
        ],
      }),
    }));
    expect(r.deterministicReasons).toContain("RHR +12%");
    expect(r.cautionSignals).toContain("RHR +12%");
  });

  it("data-quality blockers go to dataQualityWarnings (not cautionSignals)", () => {
    const r = buildRecommendation(inputs("good", {
      blockers: blockers({ manualReviewRequired: true, blockers: [
        { key: "low_data_quality", category: "data_quality", reason: "coverage 20%", hard: false },
      ] }),
    }));
    expect(r.dataQualityWarnings).toContain("coverage 20%");
    expect(r.cautionSignals).not.toContain("coverage 20%");
  });

  it("missing signals appear in dataQualityWarnings", () => {
    const baseR = readiness("good");
    baseR.signals = baseR.signals.map((s) =>
      s.key === "stress"
        ? { ...s, score: null, status: "missing" as const, reason: "no stress reading" }
        : s,
    );
    const r = buildRecommendation({ ...inputs("good"), readiness: baseR });
    expect(r.dataQualityWarnings.some((w) => w.includes("stress"))).toBe(true);
  });

  it("low-confidence readiness emits a coverage warning", () => {
    const r = buildRecommendation({
      ...inputs("good"),
      readiness: { ...readiness("good"), confidence: "low", signalCoverage: 0.3 },
    });
    expect(r.dataQualityWarnings.some((w) => w.includes("30%"))).toBe(true);
    expect(r.confidence).toBe("low");
  });
});

describe("riskLevel + confidence carry-through", () => {
  it("uses blockers.riskLevel as the rec.riskLevel", () => {
    const r = buildRecommendation(inputs("prime", {
      blockers: blockers({ riskLevel: "medium" }),
    }));
    expect(r.riskLevel).toBe("medium");
  });

  it("uses readiness.confidence as the rec.confidence (non-manual-review path)", () => {
    const r = buildRecommendation({
      ...inputs("good"),
      readiness: { ...readiness("good"), confidence: "medium" },
    });
    expect(r.confidence).toBe("medium");
  });
});
