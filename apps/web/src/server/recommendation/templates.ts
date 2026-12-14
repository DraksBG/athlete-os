// Phase 7.2 — Recommendation type selection + session templates.
// Per APP_PLAN §18.2 RecommendationType and §18.4-18.6 day-logic.
//
// Per pre-Phase-7 review MUST-FIX #1: physiological blockers do NOT collapse
// to manual_review_needed. They constrain the deterministic type to one of
// rest / deload / easy_run / recovery_run / mobility / walk. Only data-quality
// blockers produce manual_review_needed.

import type { BlockerResult, RiskLevel } from "./blockers";
import type { ReadinessResult, ReadinessZone } from "./readiness";

// `RecommendationType` values per APP_PLAN §18.2. Note (per post-impl
// SHOULD-FIX #3): Phase 7.2 only AUTOMATICALLY selects from the subset
// `hard_run | progressive_run | easy_run | recovery_run | rest |
// manual_review_needed`. The remaining types (`long_run`, `strength_*`,
// `mobility`, `walk`, `deload`) are reserved for the weekly planner
// (Phase 10) and manual user override — their templates exist so the
// dashboard can render them when manually selected.
export type RecommendationType =
  | "hard_run"
  | "easy_run"
  | "long_run"
  | "progressive_run"
  | "recovery_run"
  | "strength_progression"
  | "strength_maintenance"
  | "mobility"
  | "walk"
  | "rest"
  | "deload"
  | "manual_review_needed";

export type Confidence = "high" | "medium" | "low";

export interface SessionDetails {
  durationMinutes: number | null;
  /** Garmin HR zone label (e.g. "Z2", "Z3-Z4", "Recovery"). Null for non-HR sessions. */
  targetHrZone: string | null;
  /** Pace prescription (free-form, e.g. "tempo @ 4:30/km"). Null when not prescribed. */
  targetPace: string | null;
  /** Strength session prescription (e.g. "3x5 squat @ 80% 1RM"). Null for cardio. */
  strengthPrescription: string | null;
  /** Notes carried into the AI explanation in Phase 8. */
  notes: string;
}

export interface RecommendationDecision {
  type: RecommendationType;
  sessionTitle: string;
  sessionDetails: SessionDetails;
  riskLevel: RiskLevel;
  confidence: Confidence;
  /** Deterministic reasons that drove the decision. The AI orchestrator (Phase 8)
   *  may NOT contradict these when explaining. */
  deterministicReasons: string[];
  positiveSignals: string[];
  cautionSignals: string[];
  dataQualityWarnings: string[];
}

export interface RecommendationInputs {
  readiness: ReadinessResult;
  blockers: BlockerResult;
  /** Optional context: was today's last activity a long run? Used to bias
   *  toward recovery the day after a long run. Null = unknown. */
  yesterdayWasLongRun?: boolean;
  /** Days since the last hard day (0 = today). Null = unknown. */
  daysSinceLastHardDay: number | null;
}

function pickType(inputs: RecommendationInputs): RecommendationType {
  const { readiness, blockers } = inputs;

  // Per pre-Phase-7 review MUST-FIX #1: data-quality first → manual review.
  if (blockers.manualReviewRequired) return "manual_review_needed";

  // Hard blockers → constrain to deterministic safe types (NOT manual review).
  // Per post-impl MUST-FIX #1: red_flag readiness MUST select `rest` (matches
  // the no-blocker red_flag path). Recovery_run reserved for high-risk
  // medium-zone scenarios where light activity is still safe.
  if (blockers.hardTrainingBlocked) {
    const hasIllness = blockers.blockers.some((b) =>
      b.key === "illness_symptoms" || b.key === "high_pain"
    );
    if (hasIllness) return "rest";
    if (readiness.zone === "red_flag") return "rest";
    if (blockers.riskLevel === "high") return "recovery_run";
    // Sleep/RHR/load-spike alone (medium) → easy_run.
    return "easy_run";
  }

  // No blockers — let the readiness zone drive selection.
  return mapZoneToType(readiness.zone, inputs);
}

function mapZoneToType(zone: ReadinessZone, inputs: RecommendationInputs): RecommendationType {
  const { daysSinceLastHardDay, yesterdayWasLongRun } = inputs;
  switch (zone) {
    case "prime": {
      // §18.4 Green-day logic: hard/progressive permitted, but spacing matters.
      // Yesterday hard (0-1 days since) → progressive instead of hard.
      if (daysSinceLastHardDay !== null && daysSinceLastHardDay <= 1) return "progressive_run";
      return "hard_run";
    }
    case "good": {
      // §18.4: normal training. Long run on day after rest, otherwise progressive.
      if (yesterdayWasLongRun) return "easy_run";
      if (daysSinceLastHardDay !== null && daysSinceLastHardDay >= 3) return "progressive_run";
      return "easy_run";
    }
    case "caution": {
      // §18.5: easy/maintenance.
      return "easy_run";
    }
    case "recovery": {
      // §18.6: recovery-biased.
      return "recovery_run";
    }
    case "red_flag": {
      // No blockers but red_flag readiness (very low score). Be conservative.
      return "rest";
    }
  }
}

const SESSION_TEMPLATES: Record<RecommendationType, Omit<SessionDetails, "notes"> & { title: string }> = {
  hard_run: {
    title: "Hard quality session",
    durationMinutes: 60,
    targetHrZone: "Z3-Z4 (threshold/intervals)",
    targetPace: "tempo or interval pace",
    strengthPrescription: null,
  },
  progressive_run: {
    title: "Progressive run",
    durationMinutes: 50,
    targetHrZone: "Z2 → Z3 progression",
    targetPace: "easy → tempo over the run",
    strengthPrescription: null,
  },
  long_run: {
    title: "Long run",
    durationMinutes: 90,
    targetHrZone: "Z2",
    targetPace: "easy aerobic",
    strengthPrescription: null,
  },
  easy_run: {
    title: "Easy aerobic run",
    durationMinutes: 40,
    targetHrZone: "Z2",
    targetPace: "easy conversational",
    strengthPrescription: null,
  },
  recovery_run: {
    title: "Recovery run",
    durationMinutes: 25,
    targetHrZone: "Z1-Z2",
    targetPace: "very easy",
    strengthPrescription: null,
  },
  strength_progression: {
    title: "Strength — progression session",
    durationMinutes: 60,
    targetHrZone: null,
    targetPace: null,
    strengthPrescription: "compound lifts, 3x5 at challenging load",
  },
  strength_maintenance: {
    title: "Strength — maintenance",
    durationMinutes: 45,
    targetHrZone: null,
    targetPace: null,
    strengthPrescription: "compound lifts, 3x8 at moderate load",
  },
  mobility: {
    title: "Mobility & flexibility",
    durationMinutes: 30,
    targetHrZone: null,
    targetPace: null,
    strengthPrescription: null,
  },
  walk: {
    title: "Easy walk",
    durationMinutes: 30,
    targetHrZone: "Z1",
    targetPace: null,
    strengthPrescription: null,
  },
  rest: {
    title: "Full rest day",
    durationMinutes: 0,
    targetHrZone: null,
    targetPace: null,
    strengthPrescription: null,
  },
  deload: {
    title: "Deload week — light movement only",
    durationMinutes: 30,
    targetHrZone: "Z1-Z2",
    targetPace: "very easy",
    strengthPrescription: null,
  },
  manual_review_needed: {
    title: "Manual review — data insufficient",
    durationMinutes: null,
    targetHrZone: null,
    targetPace: null,
    strengthPrescription: null,
  },
};

function buildReasonsFromInputs(inputs: RecommendationInputs): {
  deterministicReasons: string[];
  positiveSignals: string[];
  cautionSignals: string[];
  dataQualityWarnings: string[];
} {
  const positive: string[] = [];
  const caution: string[] = [];
  const dataQuality: string[] = [];
  const deterministic: string[] = [];

  // Per-signal: status great/good → positive; poor/very_poor → caution; missing → dataQuality.
  for (const s of inputs.readiness.signals) {
    if (s.status === "missing") {
      dataQuality.push(`${s.key} missing`);
      continue;
    }
    if (s.status === "great" || s.status === "good") positive.push(s.reason);
    else if (s.status === "poor" || s.status === "very_poor") caution.push(s.reason);
  }

  // Blockers always go into deterministic reasons + caution.
  for (const b of inputs.blockers.blockers) {
    deterministic.push(b.reason);
    if (b.category === "data_quality") dataQuality.push(b.reason);
    else caution.push(b.reason);
  }

  // Confidence-driven warning.
  if (inputs.readiness.confidence === "low") {
    dataQuality.push(`signal coverage ${(inputs.readiness.signalCoverage * 100).toFixed(0)}%`);
  }

  // Always include the readiness summary as a deterministic reason.
  deterministic.unshift(
    `readiness ${Math.round(inputs.readiness.score)}/100 → ${inputs.readiness.zone} (${inputs.readiness.confidence} confidence)`,
  );

  return {
    deterministicReasons: deterministic,
    positiveSignals: dedupe(positive),
    cautionSignals: dedupe(caution),
    dataQualityWarnings: dedupe(dataQuality),
  };
}

function dedupe(xs: string[]): string[] {
  return Array.from(new Set(xs));
}

/**
 * Top-level: pick a `RecommendationType` and fill in the canned session template.
 * The output is fully deterministic — same inputs always produce the same output.
 */
export function buildRecommendation(inputs: RecommendationInputs): RecommendationDecision {
  const type = pickType(inputs);
  const tpl = SESSION_TEMPLATES[type];
  const reasons = buildReasonsFromInputs(inputs);

  // Notes carry context for Phase 8 AI explanation.
  const notes = type === "manual_review_needed"
    ? "Data quality is too low for a confident recommendation. Add missing inputs and retry."
    : `Selected based on readiness ${Math.round(inputs.readiness.score)} (${inputs.readiness.zone}).`;

  // Per post-impl SHOULD-FIX #2: manual_review_needed should always carry
  // confidence: low — the deterministic engine couldn't make a confident call.
  const confidence: Confidence = type === "manual_review_needed"
    ? "low"
    : inputs.readiness.confidence;

  return {
    type,
    sessionTitle: tpl.title,
    sessionDetails: {
      durationMinutes: tpl.durationMinutes,
      targetHrZone: tpl.targetHrZone,
      targetPace: tpl.targetPace,
      strengthPrescription: tpl.strengthPrescription,
      notes,
    },
    riskLevel: inputs.blockers.riskLevel,
    confidence,
    ...reasons,
  };
}

// Per post-impl NIT: freeze the templates table so no consumer can mutate
// the canned defaults at runtime.
export const SESSION_TEMPLATE_BY_TYPE: Readonly<typeof SESSION_TEMPLATES> = Object.freeze(SESSION_TEMPLATES);
