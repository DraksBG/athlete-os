// POST /api/recommendation/refresh
//
// Body: { recommendationId: string }
// Returns: { ok: true, recommendation: RecommendationView } on success,
//          { ok: false, error: string } on failure.
//
// Behavior:
//   1. Auth-guard via session.
//   2. Delete the persisted rec row owned by the user (no-op if not found).
//   3. Recompute the recommendation from the current analytics snapshot.
//   4. SYNCHRONOUSLY call the AI orchestrator and persist the explanation.
//      Different from the dashboard's lazy `after()` schedule — the user
//      pressed refresh expecting fresh AI text immediately.
//   5. Re-fetch the rec view (now with AI fields populated) and return it.

import { and, eq } from "drizzle-orm";

import { requireSession } from "@/server/auth/session";
import { explainAndPersist } from "@/server/ai/orchestrator";
import { db } from "@/server/db/client";
import { recommendations } from "@/server/db/schema";
import { readProfileForCurrentUser } from "@/server/profile/actions";
import { resolveToday } from "@/server/dashboard/today";
import { getOrComputeRecommendation } from "@/server/recommendation/reader";
import { computeAndPersistRecommendation } from "@/server/recommendation/snapshot";

export async function POST(request: Request): Promise<Response> {
  const session = await requireSession();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "invalid JSON body" }, { status: 400 });
  }
  const id =
    body && typeof body === "object" && "recommendationId" in body
      ? (body as { recommendationId: unknown }).recommendationId
      : null;
  if (typeof id !== "string" || id.length === 0) {
    return Response.json(
      { ok: false, error: "recommendationId required" },
      { status: 400 },
    );
  }

  const profile = await readProfileForCurrentUser();
  if (!profile) {
    return Response.json({ ok: false, error: "no profile" }, { status: 400 });
  }

  // Step 1: drop the cached recommendation so the next read recomputes.
  await db
    .delete(recommendations)
    .where(
      and(eq(recommendations.id, id), eq(recommendations.userId, session.user.id)),
    );

  // Step 2: recompute from current analytics. This produces a fresh row
  // (new id) keyed on (user, target_date).
  const now = new Date();
  try {
    await computeAndPersistRecommendation(db, session.user.id, now, profile.timezone);
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "recompute failed",
      },
      { status: 500 },
    );
  }

  // Step 3: read the freshly-persisted rec, then synchronously generate AI.
  const today = resolveToday(now, profile.timezone);
  const rec = await getOrComputeRecommendation(
    db,
    session.user.id,
    now,
    profile.timezone,
    today.localDate,
  );
  if (!rec) {
    return Response.json(
      { ok: false, error: "recommendation unavailable after recompute" },
      { status: 500 },
    );
  }

  // explainAndPersist swallows its own errors and returns an outcome — we
  // wait so the response includes the AI text on success.
  const aiOutcome = await explainAndPersist(db, session.user.id, rec);

  // Re-read so the view reflects the AI write (if it succeeded).
  const refreshed =
    aiOutcome.ok && aiOutcome.output
      ? await getOrComputeRecommendation(
          db,
          session.user.id,
          now,
          profile.timezone,
          today.localDate,
        )
      : rec;

  return Response.json({
    ok: true,
    recommendation: refreshed,
    aiAttempted: true,
    aiOk: aiOutcome.ok,
    aiReason: aiOutcome.ok ? null : aiOutcome.reason ?? "AI explanation skipped",
  });
}
