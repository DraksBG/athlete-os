// Pure (non-server-action) implementation of saveProfile / readProfile.
// Tests import this module directly with stub deps. The "use server"
// wrapper in actions.ts re-exports thin one-arg adapters that hit the
// real session helper + db.

import { profileInputSchema, type ProfileInput } from "@athleteos/schemas/profile";
import { eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { athleteProfiles } from "@/server/db/schema";

import type { AuthSession } from "../auth";

export type SaveProfileResult =
  | { ok: true; userId: string; completedAt: Date }
  | { ok: false; error: "validation"; issues: string[] }
  | { ok: false; error: "unauthorized" };

export interface SaveProfileDeps {
  db: Db;
  getSession: () => Promise<AuthSession>;
}

export async function saveProfileCore(
  input: ProfileInput,
  deps: SaveProfileDeps,
): Promise<SaveProfileResult> {
  let session: AuthSession;
  try {
    session = await deps.getSession();
  } catch {
    return { ok: false, error: "unauthorized" };
  }

  const parsed = profileInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "validation",
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }

  const now = new Date();
  const v = parsed.data;
  const values = {
    userId: session.user.id,
    dateOfBirth: v.dateOfBirth ?? null,
    sex: v.sex ?? null,
    heightCm: v.heightCm,
    currentWeightKg: v.currentWeightKg ?? null,
    targetWeightKg: v.targetWeightKg ?? null,
    estimatedBodyFatPct: v.estimatedBodyFatPct ?? null,
    trainingGoal: v.trainingGoal,
    experienceLevel: v.experienceLevel,
    preferredTrainingDays: v.preferredTrainingDays,
    preferredStrengthDays: v.preferredStrengthDays,
    preferredRunDays: v.preferredRunDays,
    maxWeeklyTrainingDays: v.maxWeeklyTrainingDays ?? null,
    maxWeeklyRunKm: v.maxWeeklyRunKm ?? null,
    timezone: v.timezone ?? null,
    injuryNotes: v.injuryNotes ?? null,
    healthNotes: v.healthNotes ?? null,
    completedAt: now,
    updatedAt: now,
  };

  await deps.db
    .insert(athleteProfiles)
    .values(values)
    .onConflictDoUpdate({
      target: athleteProfiles.userId,
      set: {
        dateOfBirth: values.dateOfBirth,
        sex: values.sex,
        heightCm: values.heightCm,
        currentWeightKg: values.currentWeightKg,
        targetWeightKg: values.targetWeightKg,
        estimatedBodyFatPct: values.estimatedBodyFatPct,
        trainingGoal: values.trainingGoal,
        experienceLevel: values.experienceLevel,
        preferredTrainingDays: values.preferredTrainingDays,
        preferredStrengthDays: values.preferredStrengthDays,
        preferredRunDays: values.preferredRunDays,
        maxWeeklyTrainingDays: values.maxWeeklyTrainingDays,
        maxWeeklyRunKm: values.maxWeeklyRunKm,
        timezone: values.timezone,
        injuryNotes: values.injuryNotes,
        healthNotes: values.healthNotes,
        completedAt: now,
        updatedAt: now,
      },
    });

  return { ok: true, userId: session.user.id, completedAt: now };
}

export async function readProfileCore(deps: SaveProfileDeps) {
  const session = await deps.getSession();
  const rows = await deps.db
    .select()
    .from(athleteProfiles)
    .where(eq(athleteProfiles.userId, session.user.id))
    .limit(1);
  return rows[0] ?? null;
}
