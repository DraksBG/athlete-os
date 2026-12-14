import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Phase 7.3 — Recommendations table per APP_PLAN.md §15.12.
//
// One row per `(user_id, target_date)`: idempotent upsert per day. The
// orchestrator (Phase 7.3) writes this row on demand; Phase 8 fills the
// `ai_*` columns when the AI explanation lands.
export const recommendations = pgTable(
  "recommendations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Date the recommendation was COMPUTED on. */
    date: date("date").notNull(),
    /** Date the recommendation is FOR. May be the same as `date`. */
    targetDate: date("target_date").notNull(),
    readinessScore: integer("readiness_score").notNull(),
    readinessZone: text("readiness_zone").notNull(),
    recommendationType: text("recommendation_type").notNull(),
    sessionTitle: text("session_title").notNull(),
    sessionDetails: jsonb("session_details").notNull(),
    riskLevel: text("risk_level").notNull(),
    confidence: text("confidence").notNull(),
    deterministicReasons: jsonb("deterministic_reasons").notNull(),
    positiveSignals: jsonb("positive_signals").notNull(),
    cautionSignals: jsonb("caution_signals").notNull(),
    dataQualityWarnings: jsonb("data_quality_warnings").notNull(),
    aiExplanation: text("ai_explanation"),
    aiProvider: text("ai_provider"),
    aiModel: text("ai_model"),
    aiOutput: jsonb("ai_output"),
    accepted: boolean("accepted"),
    userFeedback: text("user_feedback"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("recommendations_user_target_date_unique").on(table.userId, table.targetDate),
    check(
      "recommendations_zone_check",
      sql`"readiness_zone" IN ('prime', 'good', 'caution', 'recovery', 'red_flag')`,
    ),
    check(
      "recommendations_risk_check",
      sql`"risk_level" IN ('low', 'medium', 'high')`,
    ),
    check(
      "recommendations_confidence_check",
      sql`"confidence" IN ('low', 'medium', 'high')`,
    ),
    check(
      "recommendations_score_range",
      sql`"readiness_score" BETWEEN 0 AND 100`,
    ),
  ],
);

export type Recommendation = typeof recommendations.$inferSelect;
export type NewRecommendation = typeof recommendations.$inferInsert;
