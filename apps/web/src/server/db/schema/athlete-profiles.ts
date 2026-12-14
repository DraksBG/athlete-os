import { sql } from "drizzle-orm";
import {
  check,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Diverges from APP_PLAN §15.2 in three places (per pre-Phase-4
// design review):
//   1. user_id text (matches actual users.id, not the §15.2 uuid).
//   2. age column REMOVED — derive from date_of_birth in a server helper.
//   3. completed_at added — onboarding sets this; profile guard checks it
//      instead of mere row presence (so abandoned partial profiles don't
//      unlock the app).
//   Plus: timezone, doublePrecision measurements, range/enum CHECK constraints.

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

const goalsList = TRAINING_GOALS.map((s) => `'${s}'`).join(", ");
const levelsList = EXPERIENCE_LEVELS.map((s) => `'${s}'`).join(", ");
const sexList = SEX_VALUES.map((s) => `'${s}'`).join(", ");

export const athleteProfiles = pgTable(
  "athlete_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dateOfBirth: date("date_of_birth"),
    sex: text("sex"),
    heightCm: doublePrecision("height_cm").notNull(),
    currentWeightKg: doublePrecision("current_weight_kg"),
    targetWeightKg: doublePrecision("target_weight_kg"),
    estimatedBodyFatPct: doublePrecision("estimated_body_fat_pct"),
    trainingGoal: text("training_goal").notNull(),
    experienceLevel: text("experience_level").notNull(),
    preferredTrainingDays: jsonb("preferred_training_days")
      .notNull()
      .default(sql`'[]'::jsonb`),
    preferredStrengthDays: jsonb("preferred_strength_days")
      .notNull()
      .default(sql`'[]'::jsonb`),
    preferredRunDays: jsonb("preferred_run_days").notNull().default(sql`'[]'::jsonb`),
    maxWeeklyTrainingDays: integer("max_weekly_training_days"),
    maxWeeklyRunKm: doublePrecision("max_weekly_run_km"),
    timezone: text("timezone"),
    injuryNotes: text("injury_notes"),
    healthNotes: text("health_notes"),
    // Semantics: "last successful complete-profile save". Set on EVERY
    // successful save (initial onboarding + every edit) — not just first
    // completion. The (authenticated) layout guard treats `completed_at IS
    // NOT NULL` as the unlock condition. If we ever need a true "first
    // completion" timestamp, add a separate `first_completed_at` column.
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Single unique index on user_id — also serves equality lookups, so no
    // separate non-unique index is needed (per post-Phase-4 review).
    uniqueIndex("athlete_profiles_user_id_unique").on(table.userId),
    check(
      "athlete_profiles_training_goal_check",
      sql.raw(`"training_goal" IN (${goalsList})`),
    ),
    check(
      "athlete_profiles_experience_level_check",
      sql.raw(`"experience_level" IN (${levelsList})`),
    ),
    check(
      "athlete_profiles_sex_check",
      sql.raw(`"sex" IS NULL OR "sex" IN (${sexList})`),
    ),
    check(
      "athlete_profiles_height_range",
      sql`"height_cm" BETWEEN 100 AND 250`,
    ),
    check(
      "athlete_profiles_current_weight_range",
      sql`"current_weight_kg" IS NULL OR ("current_weight_kg" BETWEEN 30 AND 250)`,
    ),
    check(
      "athlete_profiles_target_weight_range",
      sql`"target_weight_kg" IS NULL OR ("target_weight_kg" BETWEEN 30 AND 250)`,
    ),
    check(
      "athlete_profiles_body_fat_range",
      sql`"estimated_body_fat_pct" IS NULL OR ("estimated_body_fat_pct" BETWEEN 2 AND 60)`,
    ),
    check(
      "athlete_profiles_max_training_days_range",
      sql`"max_weekly_training_days" IS NULL OR ("max_weekly_training_days" BETWEEN 0 AND 14)`,
    ),
    check(
      "athlete_profiles_max_run_km_range",
      sql`"max_weekly_run_km" IS NULL OR ("max_weekly_run_km" BETWEEN 0 AND 300)`,
    ),
  ],
);

export type AthleteProfile = typeof athleteProfiles.$inferSelect;
export type NewAthleteProfile = typeof athleteProfiles.$inferInsert;
