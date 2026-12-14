// Phase 7.4 — Read-side helpers for the dashboard.

import { and, eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { recommendations } from "@/server/db/schema";

import { after } from "next/server";

import { explainAndPersist } from "@/server/ai/orchestrator";
import {
  aiDailyRecommendationSchema,
  type AiDailyRecommendation,
} from "@/server/ai/schemas";

import { computeAndPersistRecommendation } from "./snapshot";
import type {
  RecommendationDecision,
  RecommendationType,
} from "./templates";

export interface RecommendationView {
  /** Immutable recommendation row id. Required for AI-write race safety
   *  (post-launch MUST-FIX): if the row is deleted+recreated between
   *  schedule and AI completion, the persist by-id must no-op. */
  id: string;
  date: string;
  targetDate: string;
  readinessScore: number;
  readinessZone: "prime" | "good" | "caution" | "recovery" | "red_flag";
  type: RecommendationType;
  sessionTitle: string;
  sessionDetails: RecommendationDecision["sessionDetails"];
  riskLevel: "low" | "medium" | "high";
  confidence: "low" | "medium" | "high";
  deterministicReasons: string[];
  positiveSignals: string[];
  cautionSignals: string[];
  dataQualityWarnings: string[];
  /** Phase 8.0 — AI-generated plain-language explanation. Null when no AI
   *  call has been made yet OR when the AI output failed validation. The
   *  deterministic recommendation always renders regardless. */
  aiExplanation: string | null;
  aiProvider: string | null;
  aiModel: string | null;
  /** Full structured AI output, Zod-validated at read time. Returns null
   *  if the persisted jsonb fails revalidation (defensive: allows the AI
   *  schema to evolve without crashing the dashboard on stale rows). */
  aiOutput: AiDailyRecommendation | null;
  /** Phase 8.0 final-launch fix: true when this row's `date` (computed-on
   *  date) is older than today's athlete-local date. Indicates the cache
   *  invalidation after a recent ingest may have failed; user is reading
   *  yesterday's compute result. The card surfaces this with a chip. */
  isStale: boolean;
}

async function fetchRow(
  db: Db,
  userId: string,
  targetDate: string,
  todayLocal: string = targetDate,
): Promise<RecommendationView | null> {
  const rows = await db
    .select()
    .from(recommendations)
    .where(
      and(
        eq(recommendations.userId, userId),
        eq(recommendations.targetDate, targetDate),
      ),
    )
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    date: r.date,
    targetDate: r.targetDate,
    readinessScore: r.readinessScore,
    readinessZone: r.readinessZone as RecommendationView["readinessZone"],
    type: r.recommendationType as RecommendationType,
    sessionTitle: r.sessionTitle,
    sessionDetails: r.sessionDetails as RecommendationDecision["sessionDetails"],
    riskLevel: r.riskLevel as RecommendationView["riskLevel"],
    confidence: r.confidence as RecommendationView["confidence"],
    deterministicReasons: r.deterministicReasons as string[],
    positiveSignals: r.positiveSignals as string[],
    cautionSignals: r.cautionSignals as string[],
    dataQualityWarnings: r.dataQualityWarnings as string[],
    aiExplanation: r.aiExplanation,
    aiProvider: r.aiProvider,
    aiModel: r.aiModel,
    aiOutput: r.aiOutput ? safeParseAiOutput(r.aiOutput) : null,
    isStale: r.date < todayLocal,
  };
}

function safeParseAiOutput(raw: unknown): AiDailyRecommendation | null {
  const parsed = aiDailyRecommendationSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Read or compute the recommendation for today. If a row already exists for
 * `targetDate` we return it as-is. Otherwise we compute + persist on demand.
 *
 * Per Phase 6.2: ingest already keeps analytics snapshots fresh, so the
 * compute path here usually returns the same result as a cached row.
 */
export async function getOrComputeRecommendation(
  db: Db,
  userId: string,
  now: Date,
  tz: string | null | undefined,
  todayLocal: string,
): Promise<RecommendationView | null> {
  const existing = await fetchRow(db, userId, todayLocal, todayLocal);
  if (existing) {
    if (existing.aiExplanation === null) scheduleAiExplain(db, userId, existing);
    return existing;
  }
  try {
    await computeAndPersistRecommendation(db, userId, now, tz);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[recommendation] compute-on-demand failed", { userId, err });
    return null;
  }
  const fresh = await fetchRow(db, userId, todayLocal, todayLocal);
  if (fresh && fresh.aiExplanation === null) scheduleAiExplain(db, userId, fresh);
  return fresh;
}

/**
 * Schedule the AI explanation as background work. Per Phase 8.0 MUST-FIX #1:
 * use Next.js `after()` for serverless-safe execution (the function stays
 * alive until the promise resolves on Vercel/Edge). When `after()` is not
 * available (vitest, scripts, ad-hoc runs) we fall back to fire-and-forget
 * with `.catch` so test environments don't crash and dev scripts still work.
 */
function scheduleAiExplain(db: Db, userId: string, rec: RecommendationView): void {
  try {
    after(() => explainAndPersist(db, userId, rec));
  } catch {
    // Outside a request scope — silently fall back to local fire-and-forget.
    // (Used by tests; in dev/test the AI call still completes inside the
    // running process even without `after`.)
    void explainAndPersist(db, userId, rec).catch(() => {
      /* errors logged inside explainAndPersist */
    });
  }
}
