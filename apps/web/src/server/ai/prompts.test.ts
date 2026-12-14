import { describe, expect, it } from "vitest";

import type { RecommendationView } from "@/server/recommendation/reader";

import { buildDailyRecommendationPrompt } from "./prompts";

const sampleRec: RecommendationView = {
  id: "rec-test-id",
  date: "2026-05-10",
  targetDate: "2026-05-10",
  readinessScore: 88,
  readinessZone: "prime",
  type: "hard_run",
  sessionTitle: "Hard quality session",
  sessionDetails: {
    durationMinutes: 60,
    targetHrZone: "Z3-Z4",
    targetPace: "tempo",
    strengthPrescription: null,
    notes: "",
  },
  riskLevel: "low",
  confidence: "high",
  deterministicReasons: ["readiness 88/100 → prime (high confidence)"],
  positiveSignals: ["HRV +5% vs baseline", "sleep on baseline"],
  cautionSignals: [],
  dataQualityWarnings: [],
  aiExplanation: null,
  aiProvider: null,
  aiModel: null,
  aiOutput: null,
  isStale: false,
};

describe("buildDailyRecommendationPrompt", () => {
  it("includes the safety preamble in the system prompt", () => {
    const { system } = buildDailyRecommendationPrompt(sampleRec, false);
    expect(system).toContain("not allowed to invent metrics");
    expect(system).toContain("not allowed to override deterministic safety blockers");
    expect(system).toContain("not allowed to diagnose");
    expect(system).toContain("Return valid JSON only");
  });

  it("includes the deterministic recommendation in the user prompt", () => {
    const { user } = buildDailyRecommendationPrompt(sampleRec, false);
    expect(user).toContain("Hard quality session");
    expect(user).toContain("hard_run");
    expect(user).toContain("88/100");
    expect(user).toContain("prime");
  });

  it("includes positive and caution signals", () => {
    const { user } = buildDailyRecommendationPrompt(sampleRec, false);
    expect(user).toContain("HRV +5% vs baseline");
    expect(user).toContain("sleep on baseline");
  });

  it("does NOT include retry hint on first attempt", () => {
    const { user } = buildDailyRecommendationPrompt(sampleRec, false);
    expect(user).not.toContain("previous response failed JSON");
  });

  it("INCLUDES retry hint on second attempt", () => {
    const { user } = buildDailyRecommendationPrompt(sampleRec, true);
    expect(user).toContain("previous response failed JSON");
  });

  it("pins the recommendedSession.type to the deterministic type", () => {
    const { user } = buildDailyRecommendationPrompt(sampleRec, false);
    expect(user).toContain('MUST be exactly "hard_run"');
  });

  it("renders 'n/a' for null session fields", () => {
    const recWithNulls: RecommendationView = {
      ...sampleRec,
      sessionDetails: {
        durationMinutes: null,
        targetHrZone: null,
        targetPace: null,
        strengthPrescription: null,
        notes: "",
      },
    };
    const { user } = buildDailyRecommendationPrompt(recWithNulls, false);
    expect(user).toContain("HR zone: n/a");
    expect(user).toContain("Pace: n/a");
  });
});
