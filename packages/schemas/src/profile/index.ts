import { z } from "zod";

export const TRAINING_GOALS = [
  "build_endurance",
  "build_strength",
  "lose_weight",
  "maintain",
  "compete",
] as const;

export const EXPERIENCE_LEVELS = [
  "beginner",
  "intermediate",
  "advanced",
  "elite",
] as const;

export const SEX_VALUES = ["male", "female", "other"] as const;

export const WEEKDAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;

export type TrainingGoal = (typeof TRAINING_GOALS)[number];
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export type Sex = (typeof SEX_VALUES)[number];
export type Weekday = (typeof WEEKDAYS)[number];

const dateOfBirthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(s);
    if (!Number.isFinite(d.getTime())) return false;
    const now = new Date();
    const minYear = now.getUTCFullYear() - 120;
    const maxYear = now.getUTCFullYear() - 5;
    const y = Number(s.slice(0, 4));
    return y >= minYear && y <= maxYear;
  }, "implausible birth year");

const weekdayList = z.array(z.enum(WEEKDAYS));

// Mirrors the athlete_profiles Drizzle table. Required fields match the
// Postgres NOT NULL columns; ranges match the CHECK constraints; all
// validation is shared client + server.
export const profileInputSchema = z
  .object({
    dateOfBirth: dateOfBirthSchema.optional().nullable(),
    sex: z.enum(SEX_VALUES).optional().nullable(),
    heightCm: z.number().min(100).max(250),
    currentWeightKg: z.number().min(30).max(250).optional().nullable(),
    targetWeightKg: z.number().min(30).max(250).optional().nullable(),
    estimatedBodyFatPct: z.number().min(2).max(60).optional().nullable(),
    trainingGoal: z.enum(TRAINING_GOALS),
    experienceLevel: z.enum(EXPERIENCE_LEVELS),
    preferredTrainingDays: weekdayList.default([]),
    preferredStrengthDays: weekdayList.default([]),
    preferredRunDays: weekdayList.default([]),
    maxWeeklyTrainingDays: z.number().int().min(0).max(14).optional().nullable(),
    maxWeeklyRunKm: z.number().min(0).max(300).optional().nullable(),
    timezone: z.string().min(1).max(64).optional().nullable(),
    injuryNotes: z.string().max(2000).optional().nullable(),
    healthNotes: z.string().max(2000).optional().nullable(),
  })
  .strict();

export type ProfileInput = z.infer<typeof profileInputSchema>;

/**
 * Compute age from a YYYY-MM-DD date_of_birth. Returns null if dob is null.
 * Per pre-Phase-4 design review: age is derived, not stored.
 */
export function ageFromDateOfBirth(
  dob: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!dob) return null;
  const birth = new Date(`${dob}T00:00:00Z`);
  if (!Number.isFinite(birth.getTime())) return null;
  const yearDelta = now.getUTCFullYear() - birth.getUTCFullYear();
  const monthDelta = now.getUTCMonth() - birth.getUTCMonth();
  const dayDelta = now.getUTCDate() - birth.getUTCDate();
  if (monthDelta < 0 || (monthDelta === 0 && dayDelta < 0)) {
    return yearDelta - 1;
  }
  return yearDelta;
}
