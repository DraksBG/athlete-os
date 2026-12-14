// Phase 7.0 — Readiness score + zones (deterministic, pure functions).
// Per APP_PLAN §17.4 weights and §17.5 zones. Per pre-Phase-7 design review:
//   - Take a narrow `ReadinessInputs` DTO; do NOT consume `DailyAnalyticsSnapshot`
//     directly (decouples readiness math from analytics schema).
//   - Each signal returns 0..100 sub-score + per-signal explanation metadata
//     (score, baseWeight, effectiveWeight, status, reason).
//   - Missing signals are excluded; remaining weights are renormalized.
//   - Confidence is gated by `signalCoverage` (sum of available weights /
//     total weights). Thin coverage caps zone (post-impl MUST-FIX #2) so
//     `{prime, low-confidence}` is impossible.

export type SignalKey =
  | "hrv"
  | "rhr"
  | "sleep"
  | "load"
  | "intensity_spacing"
  | "checkin"
  | "stress";

export type SignalStatus =
  | "missing"
  | "very_poor"
  | "poor"
  | "neutral"
  | "good"
  | "great";

export interface ReadinessSignalResult {
  key: SignalKey;
  /** 0..100; null when status === "missing". */
  score: number | null;
  /** Nominal §17.4 weight for this signal. Constant per signal. */
  baseWeight: number;
  /** Post-redistribution weight: this signal's actual share of the final score
   *  in [0,1]. Sums to 1.0 across present signals; 0 when missing. */
  effectiveWeight: number;
  status: SignalStatus;
  /** Human-readable explanation (short). */
  reason: string;
}

export type ReadinessZone = "prime" | "good" | "caution" | "recovery" | "red_flag";
export type Confidence = "high" | "medium" | "low";

export interface ReadinessResult {
  /** 0..100 — weighted average of available signals, renormalized. */
  score: number;
  /** Confidence-capped zone — safe for downstream use without re-checking
   *  confidence. Per post-impl MUST-FIX #2: a `prime` raw score with low
   *  confidence is downgraded to `caution`. */
  zone: ReadinessZone;
  /** Raw zone before confidence cap. Useful for diagnostics, NOT for action. */
  rawZone: ReadinessZone;
  confidence: Confidence;
  /** 0..1 — fraction of total possible weight that had data. */
  signalCoverage: number;
  signals: ReadinessSignalResult[];
}

export interface ReadinessInputs {
  /** Per-metric values from the analytics snapshot. Null = no data. */
  hrv: { deltaPercent: number | null };
  rhr: { deltaPercent: number | null };
  sleep: { debtMinutes: number | null };
  /** Acute/chronic ratio (Phase 6.1). Null = no data. */
  acwr: number | null;
  /** Number of hard days in the last 7 days. Null = unknown. */
  hardDayCountIn7d: number | null;
  /** Subjective check-in. All fields nullable; null whole-object when no checkin today. */
  checkin: {
    fatigue: number | null; // 1-10 (10=high fatigue, scored as bad)
    soreness: number | null; // 1-10 (10=high soreness, scored as bad)
    motivation: number | null; // 1-10 (10=high motivation, scored as good)
    mood: number | null; // 1-10 (10=high mood, scored as good)
  } | null;
  /** Garmin stress 0..100 (higher = more stress, lower = better). Null = unknown. */
  stressScore: number | null;
}

// §17.4 weights as fractions summing to 1.0.
const WEIGHTS = Object.freeze({
  hrv: 0.20,
  rhr: 0.15,
  sleep: 0.20,
  load: 0.15,
  intensity_spacing: 0.10,
  checkin: 0.10,
  stress: 0.10,
}) as Readonly<Record<SignalKey, number>>;

// Zone thresholds per §17.5.
function classifyZone(score: number): ReadinessZone {
  if (score >= 85) return "prime";
  if (score >= 70) return "good";
  if (score >= 55) return "caution";
  if (score >= 40) return "recovery";
  return "red_flag";
}

/** NaN-safe finite check (post-impl MUST-FIX #3). */
function isFiniteNumber(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

/** Linear ramp from `(at0, 0)` to `(at100, 100)` clamped to [0,100]. */
function rampScore(value: number, at0: number, at100: number): number {
  if (at0 === at100) return 50;
  const t = (value - at0) / (at100 - at0);
  return Math.max(0, Math.min(100, t * 100));
}

function makeMissingSignal(key: SignalKey, reason: string): ReadinessSignalResult {
  return {
    key,
    score: null,
    baseWeight: WEIGHTS[key],
    effectiveWeight: 0,
    status: "missing",
    reason,
  };
}

function scoreHrv(hrv: ReadinessInputs["hrv"]): ReadinessSignalResult {
  if (!isFiniteNumber(hrv.deltaPercent)) {
    return makeMissingSignal("hrv", "no HRV reading");
  }
  // -25% → 0 (very poor). +10% → 100. 0% → ~71 (rewards being at-or-above).
  const score = rampScore(hrv.deltaPercent, -25, 10);
  return {
    key: "hrv",
    score,
    baseWeight: WEIGHTS.hrv,
    effectiveWeight: 0, // filled in by computeReadiness
    status: mapStatus(score),
    reason: `HRV ${formatPct(hrv.deltaPercent)} vs baseline`,
  };
}

function scoreRhr(rhr: ReadinessInputs["rhr"]): ReadinessSignalResult {
  if (!isFiniteNumber(rhr.deltaPercent)) {
    return makeMissingSignal("rhr", "no RHR reading");
  }
  // RHR: lower-is-better. +20% → 0. -10% → 100. 0% → ~67.
  const score = rampScore(rhr.deltaPercent, 20, -10);
  return {
    key: "rhr",
    score,
    baseWeight: WEIGHTS.rhr,
    effectiveWeight: 0,
    status: mapStatus(score),
    reason: `RHR ${formatPct(rhr.deltaPercent)} vs baseline`,
  };
}

function scoreSleep(sleep: ReadinessInputs["sleep"]): ReadinessSignalResult {
  if (!isFiniteNumber(sleep.debtMinutes)) {
    return makeMissingSignal("sleep", "no sleep data");
  }
  // 120+ min deficit → 0. -60 min surplus → 100. 0 → ~67.
  const score = rampScore(sleep.debtMinutes, 120, -60);
  return {
    key: "sleep",
    score,
    baseWeight: WEIGHTS.sleep,
    effectiveWeight: 0,
    status: mapStatus(score),
    reason: sleep.debtMinutes > 0
      ? `sleep deficit ${sleep.debtMinutes} min`
      : sleep.debtMinutes < 0
        ? `sleep surplus ${Math.abs(sleep.debtMinutes)} min`
        : `sleep on baseline`,
  };
}

function scoreLoad(acwr: number | null): ReadinessSignalResult {
  if (!isFiniteNumber(acwr)) {
    return makeMissingSignal("load", "no load data");
  }
  // Per post-impl SHOULD-FIX #4: ACWR sweet spot is 0.8..1.3 (plateau at 100),
  // asymmetric punishment outside (high spike is more dangerous than low).
  // Plateau:    [0.8 .. 1.3] → 100
  // Low side:   0.5 → 50    (mild penalty for detraining)
  // High side:  1.5 → 0     (steep penalty for spike risk)
  let score: number;
  if (acwr >= 0.8 && acwr <= 1.3) {
    score = 100;
  } else if (acwr < 0.8) {
    score = rampScore(acwr, 0.5, 0.8) * 0.5 + 50; // 0.5 → 50, 0.8 → 100
  } else {
    score = rampScore(acwr, 1.5, 1.3) * 1.0; // 1.3 → 100, 1.5 → 0
  }
  return {
    key: "load",
    score,
    baseWeight: WEIGHTS.load,
    effectiveWeight: 0,
    status: mapStatus(score),
    reason: `acute/chronic ratio ${acwr.toFixed(2)}`,
  };
}

function scoreIntensitySpacing(hardDays: number | null): ReadinessSignalResult {
  if (!isFiniteNumber(hardDays)) {
    return makeMissingSignal("intensity_spacing", "no hard-day count");
  }
  // 1 hard day in last 7 → 100; 4+ → 0.
  const score = rampScore(hardDays, 4, 1);
  return {
    key: "intensity_spacing",
    score,
    baseWeight: WEIGHTS.intensity_spacing,
    effectiveWeight: 0,
    status: mapStatus(score),
    reason: `${hardDays} hard day${hardDays === 1 ? "" : "s"} in last 7`,
  };
}

function scoreCheckin(checkin: ReadinessInputs["checkin"]): ReadinessSignalResult {
  if (checkin === null) {
    return makeMissingSignal("checkin", "no check-in today");
  }
  // Per post-impl NIT: fatigue/soreness are HIGHER-IS-WORSE — invert by `11 - x`.
  // Motivation/mood are HIGHER-IS-BETTER — keep as-is. NaN-safe: ignore non-finite.
  const samples: number[] = [];
  if (isFiniteNumber(checkin.fatigue)) samples.push(11 - checkin.fatigue);
  if (isFiniteNumber(checkin.soreness)) samples.push(11 - checkin.soreness);
  if (isFiniteNumber(checkin.motivation)) samples.push(checkin.motivation);
  if (isFiniteNumber(checkin.mood)) samples.push(checkin.mood);
  if (samples.length === 0) {
    return makeMissingSignal("checkin", "check-in fields all null");
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  const score = rampScore(avg, 1, 10);
  return {
    key: "checkin",
    score,
    baseWeight: WEIGHTS.checkin,
    effectiveWeight: 0,
    status: mapStatus(score),
    reason: `subjective avg ${avg.toFixed(1)}/10`,
  };
}

function scoreStress(stress: number | null): ReadinessSignalResult {
  if (!isFiniteNumber(stress)) {
    return makeMissingSignal("stress", "no stress reading");
  }
  // Garmin stress 0..100; lower-is-better. 0 → 100. 80+ → 0.
  const score = rampScore(stress, 80, 0);
  return {
    key: "stress",
    score,
    baseWeight: WEIGHTS.stress,
    effectiveWeight: 0,
    status: mapStatus(score),
    reason: `stress ${Math.round(stress)}/100`,
  };
}

function mapStatus(score: number): SignalStatus {
  if (score >= 80) return "great";
  if (score >= 60) return "good";
  if (score >= 40) return "neutral";
  if (score >= 20) return "poor";
  return "very_poor";
}

function formatPct(n: number): string {
  const r = Math.round(n);
  if (r === 0) return "at baseline";
  return r > 0 ? `+${r}%` : `${r}%`;
}

/** Per post-impl MUST-FIX #2: cap action-safe `zone` by `confidence`. */
function capZoneByConfidence(zone: ReadinessZone, confidence: Confidence): ReadinessZone {
  if (confidence === "low") {
    if (zone === "prime" || zone === "good") return "caution";
    return zone;
  }
  if (confidence === "medium") {
    if (zone === "prime") return "good";
    return zone;
  }
  return zone;
}

/**
 * Compute readiness from typed inputs.
 *
 * Per pre-impl MUST-FIX #2: missing-signal redistribution + coverage gating.
 * Per post-impl MUST-FIX #1: `effectiveWeight` reports actual contribution.
 * Per post-impl MUST-FIX #2: zone is confidence-capped (action-safe).
 * Per post-impl MUST-FIX #3: NaN-safe — non-finite inputs treated as missing.
 */
export function computeReadiness(inputs: ReadinessInputs): ReadinessResult {
  const rawSignals: ReadinessSignalResult[] = [
    scoreHrv(inputs.hrv),
    scoreRhr(inputs.rhr),
    scoreSleep(inputs.sleep),
    scoreLoad(inputs.acwr),
    scoreIntensitySpacing(inputs.hardDayCountIn7d),
    scoreCheckin(inputs.checkin),
    scoreStress(inputs.stressScore),
  ];

  const present = rawSignals.filter((s) => s.score !== null);
  const totalAvailableWeight = present.reduce((sum, s) => sum + s.baseWeight, 0);
  const signalCoverage = totalAvailableWeight; // weights total 1.0

  // Per post-impl MUST-FIX #1: fill effectiveWeight with normalized share.
  const signals = rawSignals.map((s) => {
    if (s.score === null || totalAvailableWeight === 0) return s;
    return { ...s, effectiveWeight: s.baseWeight / totalAvailableWeight };
  });

  let weightedSum = 0;
  for (const s of present) weightedSum += (s.score as number) * s.baseWeight;
  // All-missing: per post-impl MUST-FIX #2, do NOT default to neutral 50 +
  // red_flag (overloads red_flag for "unknown"). Use rawZone = recovery and
  // let confidence=low cap from there.
  const score = totalAvailableWeight > 0 ? weightedSum / totalAvailableWeight : 50;
  const rawZone: ReadinessZone =
    totalAvailableWeight > 0 ? classifyZone(score) : "recovery";
  const confidence = computeConfidence(signalCoverage);
  const zone = capZoneByConfidence(rawZone, confidence);

  return { score, zone, rawZone, confidence, signalCoverage, signals };
}

/** Per design review #2: ≥0.7 high; ≥0.4 medium; <0.4 low. NaN-safe. */
export function computeConfidence(signalCoverage: number): Confidence {
  if (!Number.isFinite(signalCoverage) || signalCoverage < 0.4) return "low";
  if (signalCoverage >= 0.7) return "high";
  return "medium";
}

export const READINESS_WEIGHTS = WEIGHTS;
