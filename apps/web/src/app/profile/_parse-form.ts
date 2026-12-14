// Pure FormData → ProfileInput converter, used by both onboarding and
// edit-profile server actions. Returns either { ok: true, input } or
// { ok: false, issues } so the action can redirect with a useful message
// instead of silently failing.

import {
  EXPERIENCE_LEVELS,
  profileInputSchema,
  SEX_VALUES,
  TRAINING_GOALS,
  WEEKDAYS,
  type ExperienceLevel,
  type ProfileInput,
  type Sex,
  type TrainingGoal,
  type Weekday,
} from "@athleteos/schemas/profile";

type ParseOk = { ok: true; input: ProfileInput };
type ParseErr = { ok: false; issues: string[] };

function readNumber(formData: FormData, key: string): number | null {
  const v = formData.get(key);
  if (typeof v !== "string" || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function readString(formData: FormData, key: string): string | null {
  const v = formData.get(key);
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

function readWeekdays(formData: FormData, key: string): Weekday[] {
  const all = formData.getAll(key);
  const valid = new Set<string>(WEEKDAYS);
  return all.filter((v): v is Weekday => typeof v === "string" && valid.has(v));
}

function readEnum<T extends string>(
  formData: FormData,
  key: string,
  values: readonly T[],
): T | null {
  const v = formData.get(key);
  if (typeof v !== "string") return null;
  return (values as readonly string[]).includes(v) ? (v as T) : null;
}

export function parseProfileFormData(formData: FormData): ParseOk | ParseErr {
  const heightCm = readNumber(formData, "heightCm");
  const trainingGoal = readEnum<TrainingGoal>(formData, "trainingGoal", TRAINING_GOALS);
  const experienceLevel = readEnum<ExperienceLevel>(
    formData,
    "experienceLevel",
    EXPERIENCE_LEVELS,
  );

  const issues: string[] = [];
  if (heightCm === null) issues.push("heightCm: required");
  if (!trainingGoal) issues.push("trainingGoal: required");
  if (!experienceLevel) issues.push("experienceLevel: required");
  if (issues.length > 0) return { ok: false, issues };

  const candidate: ProfileInput = {
    dateOfBirth: readString(formData, "dateOfBirth"),
    sex: readEnum<Sex>(formData, "sex", SEX_VALUES),
    heightCm: heightCm!,
    currentWeightKg: readNumber(formData, "currentWeightKg"),
    targetWeightKg: readNumber(formData, "targetWeightKg"),
    estimatedBodyFatPct: readNumber(formData, "estimatedBodyFatPct"),
    trainingGoal: trainingGoal!,
    experienceLevel: experienceLevel!,
    preferredTrainingDays: readWeekdays(formData, "preferredTrainingDays"),
    preferredStrengthDays: readWeekdays(formData, "preferredStrengthDays"),
    preferredRunDays: readWeekdays(formData, "preferredRunDays"),
    maxWeeklyTrainingDays: readNumber(formData, "maxWeeklyTrainingDays"),
    maxWeeklyRunKm: readNumber(formData, "maxWeeklyRunKm"),
    timezone: readString(formData, "timezone"),
    injuryNotes: readString(formData, "injuryNotes"),
    healthNotes: readString(formData, "healthNotes"),
  };

  // Run the full Zod schema against the assembled object so range checks
  // and date-of-birth plausibility are enforced too.
  const parsed = profileInputSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, input: parsed.data };
}
