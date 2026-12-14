// Phase 7.4 — Daily check-in writer + recompute trigger.
//
// Server action consumed by the dashboard form. Validates inputs with Zod,
// upserts daily_checkins on `(user_id, date)`, then immediately recomputes
// the recommendation so the next render reflects the new data.

"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/server/db/client";
import { dailyCheckins, recommendations } from "@/server/db/schema";
import { resolveToday } from "@/server/dashboard/today";
import { readProfileForCurrentUser } from "@/server/profile/actions";

import { computeAndPersistRecommendation } from "./snapshot";

export type CheckinSubmissionResult =
  | { ok: true; date: string }
  | { ok: false; error: string };

export async function submitCheckin(formData: FormData): Promise<CheckinSubmissionResult> {
  const profile = await readProfileForCurrentUser();
  if (!profile) {
    return { ok: false, error: "Not authenticated" };
  }

  // Per post-impl MUST-FIX #1: nullable INSIDE the preprocess so blank
  // strings and missing fields collapse to null without rejecting via
  // `z.number()`. Per SHOULD-FIX #6: enforce integers.
  // Per re-validation SHOULD-FIX: do NOT use bare `Number(v)` — it accepts
  // "   " as 0, "1e1" as 10, "0x5" as 5. Trim first, then require a clean
  // decimal-integer string before converting.
  const intInRange = (min: number, max: number) =>
    z.preprocess(
      (v) => {
        if (v == null) return null;
        const s = String(v).trim();
        if (s === "") return null;
        if (!/^-?\d+$/.test(s)) return s; // pass through invalid → schema rejects
        return Number(s);
      },
      z.number().int().min(min).max(max).nullable(),
    );
  // Per SHOULD-FIX #5: normalize empty strings to null, don't persist "".
  const trimmedString = (max: number) =>
    z.preprocess(
      (v) => {
        if (v == null) return null;
        const s = String(v).trim();
        return s === "" ? null : s;
      },
      z.string().max(max).nullable(),
    );
  const checkinSchema = z.object({
    fatigue: intInRange(1, 10),
    soreness: intInRange(1, 10),
    motivation: intInRange(1, 10),
    mood: intInRange(1, 10),
    illnessSymptoms: z.preprocess((v) => v === "on" || v === true, z.boolean()),
    painScore: intInRange(0, 10),
    painLocation: trimmedString(200),
    notes: trimmedString(2000),
  });

  const raw = Object.fromEntries(formData.entries());
  const parsed = checkinSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => i.message).join(", ") };
  }
  const data = parsed.data;
  const now = new Date();
  const today = resolveToday(now, profile.timezone);

  await db
    .insert(dailyCheckins)
    .values({
      userId: profile.userId,
      date: today.localDate,
      fatigue: data.fatigue ?? null,
      soreness: data.soreness ?? null,
      motivation: data.motivation ?? null,
      mood: data.mood ?? null,
      illnessSymptoms: data.illnessSymptoms,
      painScore: data.painScore ?? null,
      painLocation: data.painLocation ?? null,
      notes: data.notes ?? null,
    })
    .onConflictDoUpdate({
      target: [dailyCheckins.userId, dailyCheckins.date],
      set: {
        fatigue: data.fatigue ?? null,
        soreness: data.soreness ?? null,
        motivation: data.motivation ?? null,
        mood: data.mood ?? null,
        illnessSymptoms: data.illnessSymptoms,
        painScore: data.painScore ?? null,
        painLocation: data.painLocation ?? null,
        notes: data.notes ?? null,
        updatedAt: now,
      },
    });

  // Per post-impl MUST-FIX #2 / SHOULD-FIX #3: invalidate the recommendation
  // row BEFORE recomputing. If recompute fails, no stale row remains; the
  // next dashboard load will retry the compute path. If recompute succeeds,
  // the upsert reinserts the same `(user_id, target_date)` row.
  await db
    .delete(recommendations)
    .where(
      and(
        eq(recommendations.userId, profile.userId),
        eq(recommendations.targetDate, today.localDate),
      ),
    );
  try {
    await computeAndPersistRecommendation(db, profile.userId, now, profile.timezone);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[checkin] post-write recompute failed", { userId: profile.userId, err });
  }

  return { ok: true, date: today.localDate };
}
