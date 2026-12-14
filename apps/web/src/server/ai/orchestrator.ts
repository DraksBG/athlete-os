// Phase 8.0 — AI orchestrator. Calls the routed provider, validates output
// with Zod, retries once on validation failure, and writes ai_* columns
// on the recommendation row. Never blocks the deterministic recommendation —
// failure leaves the row's ai_* fields null and the dashboard renders the
// deterministic-only state.

import { and, eq, isNull } from "drizzle-orm";
import OpenAI from "openai";

import type { Db } from "@/server/db/client";
import { recommendations } from "@/server/db/schema";
import type { RecommendationView } from "@/server/recommendation/reader";

import { buildDailyRecommendationPrompt } from "./prompts";
import { routeFor } from "./router";
import {
  aiDailyRecommendationSchema,
  type AiDailyRecommendation,
} from "./schemas";

interface AiSettings {
  apiKey: string;
}

export function readOpenAiSettings(): AiSettings | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  return { apiKey };
}

interface ProviderCallResult {
  ok: true;
  rawText: string;
  provider: string;
  model: string;
}

interface ProviderCallError {
  ok: false;
  reason: string;
  provider?: string;
  model?: string;
}

/** Injectable for tests — production callers use the default OpenAI client. */
export interface OpenAiCaller {
  (apiKey: string, model: string, systemPrompt: string, userPrompt: string):
    Promise<ProviderCallResult | ProviderCallError>;
}

const defaultOpenAiCaller: OpenAiCaller = async (apiKey, model, systemPrompt, userPrompt) => {
  try {
    const client = new OpenAI({ apiKey });
    const response = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      response_format: { type: "json_object" },
      // gpt-5 family only supports default temperature (1). The Zod-validate
      // + one-retry loop in `explainRecommendation` handles non-determinism.
    });
    const text = response.choices[0]?.message?.content;
    if (!text) {
      return { ok: false, reason: "empty response", provider: "openai", model };
    }
    return { ok: true, rawText: text, provider: "openai", model };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "unknown openai error",
      provider: "openai",
      model,
    };
  }
};

function parseJsonStrict(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface AiOutcome {
  ok: boolean;
  /** When ok=true, the validated payload. */
  output?: AiDailyRecommendation;
  /** When ok=true, which provider/model produced the output. */
  provider?: string;
  model?: string;
  /** Reason for failure (logging only). */
  reason?: string;
}

/**
 * Generate an AI explanation for a deterministic recommendation. Validates
 * the model output against {@link aiDailyRecommendationSchema}; retries
 * once with a tighter prompt if validation fails.
 *
 * Per post-impl SHOULD-FIX #5: forces both `recommendedSession.type` and
 * `risk.level` to match the deterministic decision so AI cannot relabel
 * the recommendation as a different intensity or risk class.
 *
 * @param caller - injectable OpenAI client (defaults to real SDK; tests pass a mock).
 */
export async function explainRecommendation(
  rec: RecommendationView,
  caller: OpenAiCaller = defaultOpenAiCaller,
): Promise<AiOutcome> {
  const settings = readOpenAiSettings();
  if (!settings) {
    return { ok: false, reason: "no OPENAI_API_KEY configured" };
  }
  const rule = routeFor("daily_recommendation_explanation");
  if (rule.preferredProvider !== "openai") {
    // Phase 8.0 only wires OpenAI; preferred non-OpenAI rules fall back.
    return { ok: false, reason: `provider ${rule.preferredProvider} not yet wired` };
  }
  const model = rule.preferredModel;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { system, user } = buildDailyRecommendationPrompt(rec, attempt > 0);
    const call = await caller(settings.apiKey, model, system, user);
    if (!call.ok) {
      return makeFailure(call.reason, call.provider, call.model);
    }
    const json = parseJsonStrict(call.rawText);
    if (json === null) continue; // try again with tighter prompt
    const parsed = aiDailyRecommendationSchema.safeParse(json);
    if (parsed.success) {
      // Per APP_PLAN §19.2: AI must NOT override safety blockers. Force
      // both `recommendedSession.type` AND `risk.level` to deterministic.
      const safe: AiDailyRecommendation = {
        ...parsed.data,
        recommendedSession: {
          ...parsed.data.recommendedSession,
          type: rec.type,
        },
        risk: {
          ...parsed.data.risk,
          level: rec.riskLevel,
        },
      };
      return { ok: true, output: safe, provider: "openai", model };
    }
  }
  return makeFailure("Zod validation failed twice", "openai", model);
}

function makeFailure(reason: string, provider?: string, model?: string): AiOutcome {
  const out: AiOutcome = { ok: false, reason };
  if (provider !== undefined) out.provider = provider;
  if (model !== undefined) out.model = model;
  return out;
}

/**
 * Persist AI explanation onto a SPECIFIC recommendations row by immutable id.
 *
 * Per final whole-app review MUST-FIX #2: keying by `(user_id, target_date)`
 * is unsafe — if the row was deleted+recreated between AI schedule and AI
 * completion (e.g. the user submitted a check-in mid-flight), the old AI
 * output would attach to the new row. Keying by `id` makes the UPDATE a
 * no-op when the row was deleted/recreated.
 *
 * Combined with `WHERE ai_explanation IS NULL` (post-impl 8.0 MUST-FIX #2)
 * this is also idempotent: a duplicate run for the same `id` writes nothing.
 */
export async function persistAiExplanation(
  db: Db,
  recommendationId: string,
  outcome: AiOutcome,
): Promise<boolean> {
  if (!outcome.ok || !outcome.output) return false;
  const result = await db
    .update(recommendations)
    .set({
      aiExplanation: outcome.output.summary,
      aiProvider: outcome.provider ?? null,
      aiModel: outcome.model ?? null,
      aiOutput: outcome.output,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(recommendations.id, recommendationId),
        isNull(recommendations.aiExplanation),
      ),
    )
    .returning({ id: recommendations.id });
  return result.length > 0;
}

/**
 * End-to-end: explain + persist by immutable recommendation id. Wraps in
 * try/catch — never throws to the caller. Returns the AiOutcome for
 * diagnostic logging. The `userId` parameter is logged but not used to
 * key the persist (see persistAiExplanation for the race-safety rationale).
 */
export async function explainAndPersist(
  db: Db,
  userId: string,
  rec: RecommendationView,
): Promise<AiOutcome> {
  try {
    const outcome = await explainRecommendation(rec);
    if (outcome.ok) {
      await persistAiExplanation(db, rec.id, outcome);
    } else {
      // eslint-disable-next-line no-console
      console.error("[ai] explanation failed", {
        userId,
        recommendationId: rec.id,
        targetDate: rec.targetDate,
        reason: outcome.reason,
        provider: outcome.provider,
        model: outcome.model,
      });
    }
    return outcome;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[ai] orchestrator threw", { userId, err });
    return { ok: false, reason: err instanceof Error ? err.message : "unknown" };
  }
}
