import { describe, expect, it } from "vitest";

import { hrvHeadline, rhrHeadline, sleepHeadline, syncTone } from "./cards";

describe("hrvHeadline", () => {
  it("renders 'HRV is X% below baseline' when deltaPercent < 0", () => {
    expect(
      hrvHeadline({
        todayValue: 56,
        baselineValue: 70,
        deltaAbsolute: -14,
        deltaPercent: -20,
        nObservations: 27,
        lowConfidence: false,
        missingToday: false,
      }),
    ).toBe("HRV is 20% below baseline");
  });

  it("renders 'HRV is X% above baseline' when deltaPercent > 0", () => {
    expect(
      hrvHeadline({
        todayValue: 80,
        baselineValue: 70,
        deltaAbsolute: 10,
        deltaPercent: 14.3,
        nObservations: 27,
        lowConfidence: false,
        missingToday: false,
      }),
    ).toBe("HRV is 14% above baseline");
  });

  it("renders 'at baseline' when deltaPercent is 0", () => {
    expect(
      hrvHeadline({
        todayValue: 70,
        baselineValue: 70,
        deltaAbsolute: 0,
        deltaPercent: 0,
        nObservations: 27,
        lowConfidence: false,
        missingToday: false,
      }),
    ).toBe("HRV at baseline (70 ms)");
  });

  it("rounds symmetrically — +0.5 and -0.5 both render '1%' (regression)", () => {
    // Plain Math.round(-0.5) === -0 but Math.round(+0.5) === 1, asymmetric.
    // Symmetric round-half-away-from-zero must render both as 1%.
    const base = {
      todayValue: 70,
      baselineValue: 70,
      deltaAbsolute: 0,
      nObservations: 27,
      lowConfidence: false,
      missingToday: false,
    } as const;
    expect(hrvHeadline({ ...base, deltaPercent: 0.5 })).toBe("HRV is 1% above baseline");
    expect(hrvHeadline({ ...base, deltaPercent: -0.5 })).toBe("HRV is 1% below baseline");
  });
});

describe("rhrHeadline", () => {
  it("uses absolute bpm in headline (per design review #5: avoid percent for RHR)", () => {
    expect(
      rhrHeadline({
        todayValue: 56,
        baselineValue: 50,
        deltaAbsolute: 6,
        deltaPercent: 12,
        nObservations: 27,
        lowConfidence: false,
        missingToday: false,
      }),
    ).toBe("RHR is 6 bpm above baseline");
  });

  it("renders 'below' when RHR is below baseline (better recovery)", () => {
    expect(
      rhrHeadline({
        todayValue: 47,
        baselineValue: 50,
        deltaAbsolute: -3,
        deltaPercent: -6,
        nObservations: 27,
        lowConfidence: false,
        missingToday: false,
      }),
    ).toBe("RHR is 3 bpm below baseline");
  });
});

describe("sleepHeadline", () => {
  it("renders 'Sleep deficit' when debt > 0", () => {
    expect(sleepHeadline(90)).toBe("Sleep deficit: 90 min");
  });

  it("renders 'Sleep surplus' when debt < 0 (per design review #2)", () => {
    expect(sleepHeadline(-60)).toBe("Sleep surplus: 60 min");
  });

  it("renders 'on baseline' when debt is exactly 0", () => {
    expect(sleepHeadline(0)).toBe("Sleep on baseline");
  });

  it("renders 'no baseline yet' when debt is null", () => {
    expect(sleepHeadline(null)).toBe("Sleep — no baseline yet");
  });
});

describe("syncTone", () => {
  // Sync run statuses ∈ {"pending", "success", "partial", "failed"}.
  // Per post-Phase-5 design review item #2, "pending" must render
  // in a NEUTRAL tone, not "ok" — an in-flight sync is not success.
  it("returns 'info' for pending", () => {
    expect(syncTone("pending", 0)).toBe("info");
  });

  it("returns 'ok' for clean success runs", () => {
    expect(syncTone("success", 0)).toBe("ok");
  });

  it("returns 'warn' for failed runs", () => {
    expect(syncTone("failed", 0)).toBe("warn");
  });

  it("returns 'warn' for partial runs", () => {
    expect(syncTone("partial", 0)).toBe("warn");
  });

  it("returns 'warn' for success runs that recorded errors", () => {
    expect(syncTone("success", 3)).toBe("warn");
  });
});
