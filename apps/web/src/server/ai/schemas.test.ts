import { describe, expect, it } from "vitest";

import { aiDailyRecommendationSchema } from "./schemas";

const validPayload = {
  summary: "You're cleared for a hard session today.",
  recommendedSession: {
    title: "Hard quality session",
    type: "hard_run",
    durationMinutes: 60,
    targetHrZone: "Z3-Z4",
    targetPace: "tempo",
    strengthPrescription: null,
    notes: "Warm up 10 min, then 4x6 min at threshold.",
  },
  why: {
    mainReason: "HRV is +5% above baseline and recovery is solid.",
    positiveSignals: ["HRV trending up", "sleep on baseline"],
    cautionSignals: [],
    dataQualityWarnings: [],
  },
  risk: { level: "low" as const, reasons: [] },
  alternative: {
    title: "Easy aerobic run",
    whenToChoose: "If you feel sluggish after warm-up.",
  },
  confidence: "high" as const,
  followUpQuestions: ["How did sleep feel last night?"],
};

describe("aiDailyRecommendationSchema", () => {
  it("accepts a fully-formed valid payload", () => {
    const r = aiDailyRecommendationSchema.safeParse(validPayload);
    expect(r.success).toBe(true);
  });

  it("rejects missing summary", () => {
    const bad = { ...validPayload, summary: "" };
    expect(aiDailyRecommendationSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects invalid risk level", () => {
    const bad = { ...validPayload, risk: { level: "extreme", reasons: [] } };
    expect(aiDailyRecommendationSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects invalid confidence", () => {
    const bad = { ...validPayload, confidence: "yes" };
    expect(aiDailyRecommendationSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects negative duration", () => {
    const bad = {
      ...validPayload,
      recommendedSession: { ...validPayload.recommendedSession, durationMinutes: -5 },
    };
    expect(aiDailyRecommendationSchema.safeParse(bad).success).toBe(false);
  });

  it("accepts null durationMinutes (manual review case)", () => {
    const ok = {
      ...validPayload,
      recommendedSession: { ...validPayload.recommendedSession, durationMinutes: null },
    };
    expect(aiDailyRecommendationSchema.safeParse(ok).success).toBe(true);
  });

  it("rejects non-integer duration", () => {
    const bad = {
      ...validPayload,
      recommendedSession: { ...validPayload.recommendedSession, durationMinutes: 60.5 },
    };
    expect(aiDailyRecommendationSchema.safeParse(bad).success).toBe(false);
  });

  it("caps array lengths defensively", () => {
    const bigArr = Array.from({ length: 50 }, (_, i) => `item ${i}`);
    const bad = {
      ...validPayload,
      why: { ...validPayload.why, positiveSignals: bigArr },
    };
    expect(aiDailyRecommendationSchema.safeParse(bad).success).toBe(false);
  });
});
