// Phase 8.0 — Structured AI output schema per APP_PLAN §19.5.
// Every AI response MUST validate against this Zod schema. Invalid output
// is rejected and retried once with a tighter prompt. If still invalid,
// the orchestrator returns null and the deterministic recommendation
// renders without AI explanation.

import { z } from "zod";

export const aiDailyRecommendationSchema = z.object({
  summary: z.string().min(1).max(800),
  recommendedSession: z.object({
    title: z.string().min(1).max(200),
    type: z.string().min(1).max(80),
    durationMinutes: z.number().int().min(0).max(600).nullable(),
    targetHrZone: z.string().max(80).nullable(),
    targetPace: z.string().max(120).nullable(),
    strengthPrescription: z.string().max(400).nullable(),
    notes: z.string().max(800),
  }),
  why: z.object({
    mainReason: z.string().min(1).max(400),
    positiveSignals: z.array(z.string().max(200)).max(20),
    cautionSignals: z.array(z.string().max(200)).max(20),
    dataQualityWarnings: z.array(z.string().max(200)).max(20),
  }),
  risk: z.object({
    level: z.enum(["low", "medium", "high"]),
    reasons: z.array(z.string().max(200)).max(20),
  }),
  alternative: z.object({
    title: z.string().min(1).max(200),
    whenToChoose: z.string().min(1).max(400),
  }),
  confidence: z.enum(["low", "medium", "high"]),
  followUpQuestions: z.array(z.string().max(200)).max(10),
});

export type AiDailyRecommendation = z.infer<typeof aiDailyRecommendationSchema>;
