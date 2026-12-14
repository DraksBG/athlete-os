// Phase 8.0 — Prompt templates with §19.6 safety guardrails.
//
// EVERY prompt MUST include the safety preamble. The orchestrator never
// relaxes the JSON-only requirement; output is Zod-validated.

import type { RecommendationView } from "@/server/recommendation/reader";

const SAFETY_PREAMBLE = `You are not allowed to invent metrics.
You are not allowed to override deterministic safety blockers.
You are not allowed to diagnose medical conditions.
Use only the provided data.
If data is missing, say what is missing.
Prefer conservative advice when recovery signals conflict.
Return valid JSON only — no preamble, no markdown fences, no commentary.`;

const OUTPUT_SCHEMA_DESCRIPTION = `Return JSON matching this exact shape:
{
  "summary": "2-3 sentence plain-language summary",
  "recommendedSession": {
    "title": "string",
    "type": "string (use the deterministic recommendation type as-is)",
    "durationMinutes": number | null,
    "targetHrZone": "string | null",
    "targetPace": "string | null",
    "strengthPrescription": "string | null",
    "notes": "string with 1-2 cues"
  },
  "why": {
    "mainReason": "the single most important driver",
    "positiveSignals": ["...up to 5..."],
    "cautionSignals": ["...up to 5..."],
    "dataQualityWarnings": ["...up to 5..."]
  },
  "risk": {
    "level": "low" | "medium" | "high",
    "reasons": ["...up to 5..."]
  },
  "alternative": {
    "title": "string — a sensible different choice",
    "whenToChoose": "string explaining when to swap to the alternative"
  },
  "confidence": "low" | "medium" | "high",
  "followUpQuestions": ["...up to 3 short questions to ask the user..."]
}`;

export function buildDailyRecommendationPrompt(rec: RecommendationView, retry: boolean): {
  system: string;
  user: string;
} {
  const system = `You are AthleteOS — a daily AI training advisor for ONE specific athlete.
The deterministic recommendation engine has already decided today's session.
Your job is to EXPLAIN the decision in athlete-friendly language and surface
context, NOT to override it.

${SAFETY_PREAMBLE}

${OUTPUT_SCHEMA_DESCRIPTION}`;

  const tighter = retry
    ? "\n\nIMPORTANT: your previous response failed JSON validation. Return valid JSON ONLY, no markdown, no extra prose."
    : "";

  const user = `## Deterministic recommendation (DO NOT CONTRADICT)
- Session: ${rec.sessionTitle} (${rec.type})
- Readiness: ${rec.readinessScore}/100 (${rec.readinessZone})
- Risk level: ${rec.riskLevel}
- Confidence: ${rec.confidence}
- Duration: ${rec.sessionDetails.durationMinutes ?? "not prescribed"} min
- HR zone: ${rec.sessionDetails.targetHrZone ?? "n/a"}
- Pace: ${rec.sessionDetails.targetPace ?? "n/a"}
- Strength: ${rec.sessionDetails.strengthPrescription ?? "n/a"}

## Deterministic reasons
${rec.deterministicReasons.map((r) => `- ${r}`).join("\n") || "(none)"}

## Positive signals
${rec.positiveSignals.map((r) => `- ${r}`).join("\n") || "(none)"}

## Caution signals
${rec.cautionSignals.map((r) => `- ${r}`).join("\n") || "(none)"}

## Data quality warnings
${rec.dataQualityWarnings.map((r) => `- ${r}`).join("\n") || "(none)"}

Now produce the JSON output. The \`recommendedSession.type\` MUST be exactly "${rec.type}".${tighter}`;

  return { system, user };
}
