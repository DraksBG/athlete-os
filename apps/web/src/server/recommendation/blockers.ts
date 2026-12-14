// Phase 7.1 — Hard blockers + risk-flag derivation (deterministic, pure).
// Per APP_PLAN §18.3. Per pre-Phase-7 design review #4: blockers need
// recent history (3+ day HRV, previous-day-hard) — predicates take a
// `recentSnapshots` array.
//
// Per pre-Phase-7 MUST-FIX #1: physiological blockers DO NOT collapse into
// `manual_review_needed`. Only data-quality blockers do. The block strength
// + reasons constrain the recommendation type in Phase 7.2.

import type { ReadinessInputs, ReadinessResult } from "./readiness";

export type BlockerKey =
  | "illness_symptoms"
  | "high_pain"
  | "hrv_suppressed_3d"
  | "rhr_elevated"
  | "sleep_very_poor"
  | "previous_day_hard_no_recovery"
  | "acute_load_spike"
  | "low_data_quality";

export type BlockerCategory = "health" | "performance" | "data_quality";
export type RiskLevel = "low" | "medium" | "high";

export interface Blocker {
  key: BlockerKey;
  category: BlockerCategory;
  /** Short human-readable reason. */
  reason: string;
  /** True when this blocker forces hard training off the menu. Per §18.3
   *  every listed blocker is "hard"; the field is reserved for future
   *  soft-warning predicates. */
  hard: boolean;
}

export interface BlockerInputs {
  /** Same DTO used by readiness — share the source. */
  readiness: ReadinessInputs;
  /** Optional: signal coverage from a precomputed `ReadinessResult`. If
   *  omitted, the blocker engine recomputes from `readiness`. */
  readinessResult?: ReadinessResult;
  /** Recent prior-day analytics (excluding today). Index 0 = yesterday,
   *  index 1 = day-before-yesterday, etc. Used for 3-day HRV trend. */
  recentDays: ReadonlyArray<{
    /** YYYY-MM-DD. */
    date: string;
    hrvDeltaPercent: number | null;
    /** True if any activity that day passed the §18.3 hard predicate. */
    isHardDay: boolean;
  }>;
  /** Today's illness + pain check-in fields. The readiness DTO only
   *  carries fatigue/soreness/motivation/mood, so this lives separately.
   *  Null whole-object = no check-in data; per-field nulls = field skipped. */
  checkinFlags: {
    illnessSymptoms: boolean | null;
    painScore: number | null; // 0..10
  } | null;
}

const HRV_SUPPRESSED_THRESHOLD_PCT = -10; // ≤ -10% counts as "suppressed"
const HRV_SUPPRESSED_DAYS_REQUIRED = 3;
const RHR_ELEVATED_THRESHOLD_PCT = 8; // ≥ +8% counts as "elevated"
const SLEEP_VERY_POOR_DEBT_MIN = 90; // ≥ 90 min deficit
const ACWR_SPIKE_THRESHOLD = 1.5;
const PAIN_HIGH_THRESHOLD = 6;
const DATA_QUALITY_COVERAGE_FLOOR = 0.4;

function isFiniteNumber(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

/** §18.3 — illness symptoms = true. */
function checkIllnessSymptoms(flags: BlockerInputs["checkinFlags"]): Blocker | null {
  if (flags?.illnessSymptoms === true) {
    return {
      key: "illness_symptoms",
      category: "health",
      reason: "user reported illness symptoms",
      hard: true,
    };
  }
  return null;
}

/** §18.3 — pain >= 6. */
function checkHighPain(flags: BlockerInputs["checkinFlags"]): Blocker | null {
  if (flags && isFiniteNumber(flags.painScore) && flags.painScore >= PAIN_HIGH_THRESHOLD) {
    return {
      key: "high_pain",
      category: "health",
      reason: `pain ${flags.painScore}/10 (>= ${PAIN_HIGH_THRESHOLD})`,
      hard: true,
    };
  }
  return null;
}

/** §18.3 — HRV significantly suppressed for 3+ days.
 *
 * Per post-impl SHOULD-FIX #3: gather up to N suppressed days from the
 * combined `[today, ...recentDays]` series, skipping nulls. Fire if 3+
 * non-null observations are all suppressed. This way a missing today (e.g.
 * morning before HRV reading) doesn't silence a clear historical pattern. */
function checkHrvSuppressed3d(inputs: BlockerInputs): Blocker | null {
  const series: number[] = [];
  const today = inputs.readiness.hrv.deltaPercent;
  if (isFiniteNumber(today)) series.push(today);
  for (const d of inputs.recentDays) {
    if (isFiniteNumber(d.hrvDeltaPercent)) series.push(d.hrvDeltaPercent);
    if (series.length >= HRV_SUPPRESSED_DAYS_REQUIRED + 2) break;
  }
  if (series.length < HRV_SUPPRESSED_DAYS_REQUIRED) return null;
  const recentN = series.slice(0, HRV_SUPPRESSED_DAYS_REQUIRED);
  const allSuppressed = recentN.every((p) => p <= HRV_SUPPRESSED_THRESHOLD_PCT);
  if (!allSuppressed) return null;
  return {
    key: "hrv_suppressed_3d",
    category: "health",
    reason: `HRV ≤ ${HRV_SUPPRESSED_THRESHOLD_PCT}% for ${HRV_SUPPRESSED_DAYS_REQUIRED} days`,
    hard: true,
  };
}

/** §18.3 — RHR significantly elevated (today). */
function checkRhrElevated(inputs: BlockerInputs): Blocker | null {
  const rhrDelta = inputs.readiness.rhr.deltaPercent;
  if (!isFiniteNumber(rhrDelta) || rhrDelta < RHR_ELEVATED_THRESHOLD_PCT) return null;
  return {
    key: "rhr_elevated",
    category: "health",
    reason: `RHR +${Math.round(rhrDelta)}% vs baseline (>= ${RHR_ELEVATED_THRESHOLD_PCT}%)`,
    hard: true,
  };
}

/** §18.3 — sleep is very poor. */
function checkSleepVeryPoor(inputs: BlockerInputs): Blocker | null {
  const debt = inputs.readiness.sleep.debtMinutes;
  if (!isFiniteNumber(debt) || debt < SLEEP_VERY_POOR_DEBT_MIN) return null;
  return {
    key: "sleep_very_poor",
    category: "health",
    reason: `sleep deficit ${debt} min (>= ${SLEEP_VERY_POOR_DEBT_MIN})`,
    hard: true,
  };
}

/** §18.3 — previous day was hard AND recovery is KNOWN-bad.
 *
 * Per post-impl SHOULD-FIX #2: fire only when recovery evidence is present
 * and indicates poor recovery. Missing recovery data → no block (the
 * data-quality blocker handles "can't compute confidently" via manual
 * review). Otherwise an absent HRV reading would burn a hard-day plan when
 * the underlying recovery state is unknown. */
function checkPreviousDayHardNoRecovery(inputs: BlockerInputs): Blocker | null {
  const yesterday = inputs.recentDays[0];
  if (!yesterday || !yesterday.isHardDay) return null;
  const hrv = inputs.readiness.hrv.deltaPercent;
  const rhr = inputs.readiness.rhr.deltaPercent;
  const sleep = inputs.readiness.sleep.debtMinutes;
  const hrvBad = isFiniteNumber(hrv) && hrv < 0;
  const rhrBad = isFiniteNumber(rhr) && rhr > 5;
  const sleepBad = isFiniteNumber(sleep) && sleep > 30;
  if (!hrvBad && !rhrBad && !sleepBad) return null; // no KNOWN-bad signal
  const reasons: string[] = [];
  if (hrvBad) reasons.push(`HRV ${formatPctSigned(hrv as number)}`);
  if (rhrBad) reasons.push(`RHR ${formatPctSigned(rhr as number)}`);
  if (sleepBad) reasons.push(`sleep deficit ${sleep} min`);
  return {
    key: "previous_day_hard_no_recovery",
    category: "performance",
    reason: `yesterday was hard and today shows ${reasons.join(", ")}`,
    hard: true,
  };
}

function formatPctSigned(n: number): string {
  const r = Math.round(n);
  return r >= 0 ? `+${r}%` : `${r}%`;
}

/** §18.3 — acute load spike. */
function checkAcuteLoadSpike(inputs: BlockerInputs): Blocker | null {
  const acwr = inputs.readiness.acwr;
  if (!isFiniteNumber(acwr) || acwr < ACWR_SPIKE_THRESHOLD) return null;
  return {
    key: "acute_load_spike",
    category: "performance",
    reason: `acute/chronic ${acwr.toFixed(2)} (>= ${ACWR_SPIKE_THRESHOLD})`,
    hard: true,
  };
}

/** §18.3 — data quality is too poor for confidence.
 *
 * Per post-impl MUST-FIX #1: `hard: false` because data-quality blockers
 * route to manual review (see `manualReviewRequired`), they do NOT block
 * hard training directly. This keeps `hardTrainingBlocked` consistent with
 * `blockers.some(b => b.hard)`.
 */
function checkLowDataQuality(inputs: BlockerInputs): Blocker | null {
  // Use precomputed coverage if provided, otherwise count present signals.
  const coverage = inputs.readinessResult?.signalCoverage ?? estimateCoverage(inputs.readiness);
  if (coverage >= DATA_QUALITY_COVERAGE_FLOOR) return null;
  return {
    key: "low_data_quality",
    category: "data_quality",
    reason: `signal coverage ${(coverage * 100).toFixed(0)}% (< ${(DATA_QUALITY_COVERAGE_FLOOR * 100).toFixed(0)}%)`,
    hard: false,
  };
}

function estimateCoverage(r: ReadinessInputs): number {
  // Mirror the WEIGHTS distribution in readiness.ts. Kept narrow here to
  // avoid circular imports / coupling on the WEIGHTS const.
  let cov = 0;
  if (isFiniteNumber(r.hrv.deltaPercent)) cov += 0.20;
  if (isFiniteNumber(r.rhr.deltaPercent)) cov += 0.15;
  if (isFiniteNumber(r.sleep.debtMinutes)) cov += 0.20;
  if (isFiniteNumber(r.acwr)) cov += 0.15;
  if (isFiniteNumber(r.hardDayCountIn7d)) cov += 0.10;
  if (r.checkin && (
    isFiniteNumber(r.checkin.fatigue) || isFiniteNumber(r.checkin.soreness)
    || isFiniteNumber(r.checkin.motivation) || isFiniteNumber(r.checkin.mood)
  )) cov += 0.10;
  if (isFiniteNumber(r.stressScore)) cov += 0.10;
  return cov;
}

export interface BlockerResult {
  blockers: Blocker[];
  riskLevel: RiskLevel;
  /** True when ANY hard blocker is present — recommendation engine must NOT
   *  recommend hard training types. */
  hardTrainingBlocked: boolean;
  /** True when the data-quality blocker fired — caller should produce
   *  `manual_review_needed` per pre-Phase-7 MUST-FIX #1. */
  manualReviewRequired: boolean;
}

const ALL_PREDICATES: Array<(i: BlockerInputs) => Blocker | null> = [
  (i) => checkIllnessSymptoms(i.checkinFlags),
  (i) => checkHighPain(i.checkinFlags),
  (i) => checkHrvSuppressed3d(i),
  (i) => checkRhrElevated(i),
  (i) => checkSleepVeryPoor(i),
  (i) => checkPreviousDayHardNoRecovery(i),
  (i) => checkAcuteLoadSpike(i),
  (i) => checkLowDataQuality(i),
];

/**
 * Run every blocker predicate; aggregate to risk level + manual-review flag.
 *
 * Risk-level rule:
 *   - 2+ health blockers OR 1 health + 1 performance → high
 *   - 1 health blocker OR 2 performance blockers → medium
 *   - data-quality only OR no blockers → low (but data-quality blocker
 *     forces `manualReviewRequired`)
 */
export function evaluateBlockers(inputs: BlockerInputs): BlockerResult {
  const blockers: Blocker[] = [];
  for (const p of ALL_PREDICATES) {
    const b = p(inputs);
    if (b) blockers.push(b);
  }
  const health = blockers.filter((b) => b.category === "health").length;
  const performance = blockers.filter((b) => b.category === "performance").length;
  const dataQuality = blockers.some((b) => b.category === "data_quality");

  let riskLevel: RiskLevel;
  if (health >= 2 || (health >= 1 && performance >= 1)) riskLevel = "high";
  else if (health === 1 || performance >= 2) riskLevel = "medium";
  else if (performance === 1) riskLevel = "medium";
  else riskLevel = "low";

  // Per re-validation: redundant category check removed; `hard: false` on
  // low_data_quality already enforces the invariant.
  const hardTrainingBlocked = blockers.some((b) => b.hard);
  return {
    blockers,
    riskLevel,
    hardTrainingBlocked,
    manualReviewRequired: dataQuality,
  };
}
