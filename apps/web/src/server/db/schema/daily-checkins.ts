import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Schema only this phase. Filled by user UI in Phase 4 (onboarding +
// check-in form). Per APP_PLAN §15.10.
export const dailyCheckins = pgTable(
  "daily_checkins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    fatigue: integer("fatigue"),
    soreness: integer("soreness"),
    motivation: integer("motivation"),
    mood: integer("mood"),
    stress: integer("stress"),
    digestion: integer("digestion"),
    sleepQualitySubjective: integer("sleep_quality_subjective"),
    illnessSymptoms: boolean("illness_symptoms").notNull().default(false),
    painScore: integer("pain_score"),
    painLocation: text("pain_location"),
    travel: boolean("travel").notNull().default(false),
    alcohol: boolean("alcohol").notNull().default(false),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("daily_checkins_user_date_unique").on(table.userId, table.date),
    check(
      "daily_checkins_fatigue_range",
      sql`"fatigue" IS NULL OR ("fatigue" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_soreness_range",
      sql`"soreness" IS NULL OR ("soreness" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_motivation_range",
      sql`"motivation" IS NULL OR ("motivation" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_mood_range",
      sql`"mood" IS NULL OR ("mood" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_stress_range",
      sql`"stress" IS NULL OR ("stress" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_digestion_range",
      sql`"digestion" IS NULL OR ("digestion" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_sleep_quality_range",
      sql`"sleep_quality_subjective" IS NULL OR ("sleep_quality_subjective" BETWEEN 1 AND 10)`,
    ),
    check(
      "daily_checkins_pain_range",
      sql`"pain_score" IS NULL OR ("pain_score" BETWEEN 0 AND 10)`,
    ),
  ],
);

export type DailyCheckin = typeof dailyCheckins.$inferSelect;
export type NewDailyCheckin = typeof dailyCheckins.$inferInsert;
