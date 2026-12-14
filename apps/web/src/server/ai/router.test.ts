import { describe, expect, it } from "vitest";

import { ROUTING, routeFor } from "./router";

describe("AI router", () => {
  it("has a rule for every documented task", () => {
    const tasks = [
      "daily_recommendation_explanation",
      "weekly_review",
      "plan_second_opinion",
      "long_context_history_analysis",
      "quick_insight",
      "coach_chat",
    ] as const;
    for (const t of tasks) {
      expect(() => routeFor(t)).not.toThrow();
    }
  });

  it("routes daily_recommendation_explanation to OpenAI (Phase 8.0)", () => {
    const r = routeFor("daily_recommendation_explanation");
    expect(r.preferredProvider).toBe("openai");
    expect(r.fallbackProvider).toBe("anthropic");
  });

  it("routes plan_second_opinion to Anthropic per APP_PLAN §19.4", () => {
    const r = routeFor("plan_second_opinion");
    expect(r.preferredProvider).toBe("anthropic");
  });

  it("routes long_context to Google", () => {
    const r = routeFor("long_context_history_analysis");
    expect(r.preferredProvider).toBe("google");
  });

  it("ROUTING has no duplicate task entries", () => {
    const seen = new Set<string>();
    for (const r of ROUTING) {
      expect(seen.has(r.task)).toBe(false);
      seen.add(r.task);
    }
  });
});
