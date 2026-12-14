// One-off: hit the OpenAI orchestrator with a synthetic recommendation
// view and print the AI outcome. Verifies OPENAI_API_KEY is real and the
// Zod schema accepts the model output.

import { explainRecommendation } from "@/server/ai/orchestrator";
import type { RecommendationView } from "@/server/recommendation/reader";

const rec: RecommendationView = {
  id: "smoke-ai-rec-id",
  date: "2026-05-10",
  targetDate: "2026-05-10",
  readinessScore: 62,
  readinessZone: "caution",
  type: "easy_run",
  sessionTitle: "Easy aerobic run",
  sessionDetails: {
    durationMinutes: 35,
    targetHrZone: "Z2",
    targetPace: null,
    strengthPrescription: null,
    notes: "Conversational pace; HR cap 145 bpm.",
  },
  riskLevel: "medium",
  confidence: "medium",
  deterministicReasons: [
    "RHR is 4 bpm above your 28-day baseline",
    "Sleep debt of 90 minutes over the last week",
  ],
  positiveSignals: ["HRV within baseline range"],
  cautionSignals: ["Elevated RHR", "Sleep debt"],
  dataQualityWarnings: [],
  aiExplanation: null,
  aiProvider: null,
  aiModel: null,
  aiOutput: null,
  isStale: false,
};

const outcome = await explainRecommendation(rec);
console.log(JSON.stringify(outcome, null, 2));

if (!outcome.ok) process.exit(1);
