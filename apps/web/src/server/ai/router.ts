// Phase 8.0 — Provider router per APP_PLAN §19.3 / §19.4.
//
// Single-vendor (OpenAI) for v1. Anthropic + Google providers are added
// in Phase 8.1; the router shape already accommodates them via fallback
// fields. Per APP_PLAN: AI tasks are routed by purpose, NOT by user.

export type AiTask =
  | "daily_recommendation_explanation"
  | "weekly_review"
  | "long_context_history_analysis"
  | "plan_second_opinion"
  | "quick_insight"
  | "coach_chat";

export type Provider = "openai" | "anthropic" | "google";

export interface ModelRoutingRule {
  task: AiTask;
  preferredProvider: Provider;
  preferredModel: string;
  fallbackProvider?: Provider;
  fallbackModel?: string;
}

// Per APP_PLAN §19.4 routing table. Phase 8.0 only wires OpenAI; the rest
// of the table is documentation until Phase 8.1.
export const ROUTING: ReadonlyArray<ModelRoutingRule> = [
  {
    // Daily explanations are short, structured-output Zod-validated calls.
    // gpt-5-mini gives stronger instruction-following + structured-output
    // adherence than gpt-4o-mini at similar cost — wins the cost/quality
    // trade-off for a token-light task with a tight schema.
    task: "daily_recommendation_explanation",
    preferredProvider: "openai",
    preferredModel: "gpt-5-mini",
    fallbackProvider: "anthropic",
    fallbackModel: "claude-sonnet-4-6",
  },
  {
    task: "weekly_review",
    preferredProvider: "openai",
    preferredModel: "gpt-4o",
    fallbackProvider: "anthropic",
    fallbackModel: "claude-opus-4-7",
  },
  {
    task: "plan_second_opinion",
    preferredProvider: "anthropic",
    preferredModel: "claude-opus-4-7",
    fallbackProvider: "openai",
    fallbackModel: "gpt-4o",
  },
  {
    task: "long_context_history_analysis",
    preferredProvider: "google",
    preferredModel: "gemini-2.5-pro",
    fallbackProvider: "openai",
    fallbackModel: "gpt-4o",
  },
  {
    task: "quick_insight",
    preferredProvider: "openai",
    preferredModel: "gpt-4o-mini",
  },
  {
    task: "coach_chat",
    preferredProvider: "openai",
    preferredModel: "gpt-4o-mini",
    fallbackProvider: "anthropic",
    fallbackModel: "claude-sonnet-4-6",
  },
];

export function routeFor(task: AiTask): ModelRoutingRule {
  const rule = ROUTING.find((r) => r.task === task);
  if (!rule) {
    throw new Error(`No routing rule for AI task: ${task}`);
  }
  return rule;
}
