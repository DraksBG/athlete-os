import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import type { RecommendationView } from "@/server/recommendation/reader";

import { explainRecommendation, type OpenAiCaller } from "./orchestrator";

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
  positiveSignals: ["HRV +5% vs baseline"],
  cautionSignals: [],
  dataQualityWarnings: [],
  aiExplanation: null,
  aiProvider: null,
  aiModel: null,
  aiOutput: null,
  isStale: false,
};

const validJson = JSON.stringify({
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
    mainReason: "HRV +5% above baseline; recovery solid.",
    positiveSignals: ["HRV trending up"],
    cautionSignals: [],
    dataQualityWarnings: [],
  },
  risk: { level: "low", reasons: [] },
  alternative: { title: "Easy aerobic run", whenToChoose: "If sluggish after warm-up." },
  confidence: "high",
  followUpQuestions: ["How did sleep feel?"],
});

describe("explainRecommendation", () => {
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns ok:false when OPENAI_API_KEY is missing", async () => {
    vi.unstubAllEnvs();
    vi.stubEnv("OPENAI_API_KEY", "");
    const r = await explainRecommendation(sampleRec, async () => ({
      ok: true, rawText: validJson, provider: "openai", model: "test",
    }));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/OPENAI_API_KEY/);
  });

  it("returns validated output when AI returns valid JSON", async () => {
    const caller: OpenAiCaller = async (_k, model) => ({
      ok: true, rawText: validJson, provider: "openai", model,
    });
    const r = await explainRecommendation(sampleRec, caller);
    expect(r.ok).toBe(true);
    expect(r.output?.summary).toMatch(/cleared/);
    expect(r.provider).toBe("openai");
  });

  it("forces recommendedSession.type to deterministic value (safety blocker)", async () => {
    // AI returns a DIFFERENT type — orchestrator must clamp it.
    const tampered = JSON.parse(validJson);
    tampered.recommendedSession.type = "easy_run"; // AI tried to downgrade
    const caller: OpenAiCaller = async (_k, model) => ({
      ok: true, rawText: JSON.stringify(tampered), provider: "openai", model,
    });
    const r = await explainRecommendation(sampleRec, caller);
    expect(r.ok).toBe(true);
    expect(r.output?.recommendedSession.type).toBe("hard_run"); // forced back
  });

  it("forces risk.level to deterministic value (post-impl SHOULD-FIX #5)", async () => {
    const tampered = JSON.parse(validJson);
    tampered.risk.level = "high"; // AI tried to escalate
    const caller: OpenAiCaller = async (_k, model) => ({
      ok: true, rawText: JSON.stringify(tampered), provider: "openai", model,
    });
    const r = await explainRecommendation(sampleRec, caller);
    expect(r.ok).toBe(true);
    expect(r.output?.risk.level).toBe("low"); // matches rec.riskLevel
  });

  it("retries once on invalid JSON; succeeds on second attempt", async () => {
    let attempt = 0;
    const caller: OpenAiCaller = async (_k, model) => {
      attempt++;
      if (attempt === 1) return { ok: true, rawText: "not json {", provider: "openai", model };
      return { ok: true, rawText: validJson, provider: "openai", model };
    };
    const r = await explainRecommendation(sampleRec, caller);
    expect(r.ok).toBe(true);
    expect(attempt).toBe(2);
  });

  it("retries once on Zod-fail JSON; gives up after second invalid", async () => {
    const caller: OpenAiCaller = async (_k, model) => ({
      ok: true, rawText: '{"junk": true}', provider: "openai", model,
    });
    const r = await explainRecommendation(sampleRec, caller);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/validation/i);
  });

  it("returns provider error when caller fails", async () => {
    const caller: OpenAiCaller = async (_k, model) => ({
      ok: false, reason: "rate limited", provider: "openai", model,
    });
    const r = await explainRecommendation(sampleRec, caller);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("rate limited");
    expect(r.provider).toBe("openai");
  });
});
