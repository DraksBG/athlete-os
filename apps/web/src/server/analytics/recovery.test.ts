import { describe, expect, it } from "vitest";

import {
  computeBaseline,
  computeDeviation,
  computeSleepDebt,
  type DailyMetricRow,
} from "./recovery";

function row(date: string, value: number | null): DailyMetricRow {
  return { date, value };
}

// Generate N rows, dates 2026-04-DD..., constant value.
function constantRows(n: number, value: number | null): DailyMetricRow[] {
  return Array.from({ length: n }, (_, i) => row(
    `2026-04-${String(i + 1).padStart(2, "0")}`, value,
  ));
}

describe("computeBaseline (28-day rolling median, robust to outliers)", () => {
  it("returns null median + 0 observations + lowConfidence=true on empty input", () => {
    const r = computeBaseline([]);
    expect(r.medianValue).toBeNull();
    expect(r.nObservations).toBe(0);
    expect(r.lowConfidence).toBe(true);
  });

  it("returns null median + 0 observations when all rows are null", () => {
    const r = computeBaseline(constantRows(28, null));
    expect(r.medianValue).toBeNull();
    expect(r.nObservations).toBe(0);
    expect(r.lowConfidence).toBe(true);
  });

  it("computes the median ignoring null rows", () => {
    const rows = [
      row("2026-04-01", null),
      row("2026-04-02", 60),
      row("2026-04-03", 70),
      row("2026-04-04", null),
      row("2026-04-05", 80),
    ];
    const r = computeBaseline(rows);
    expect(r.medianValue).toBe(70);
    expect(r.nObservations).toBe(3);
  });

  it("medians an even-length series via the mean of the two middle values", () => {
    const rows = [row("a", 60), row("b", 70), row("c", 80), row("d", 90)];
    expect(computeBaseline(rows).medianValue).toBe(75);
  });

  it("median is robust to a single outlier — mean would shift far more", () => {
    // 27 days at 50 bpm + 1 day at 200 bpm. Mean = (27*50 + 200)/28 = 55.36.
    // Median = 50.
    const rows = [...constantRows(27, 50), row("2026-04-28", 200)];
    const r = computeBaseline(rows);
    expect(r.medianValue).toBe(50);
    expect(r.nObservations).toBe(28);
  });

  it("flags lowConfidence when fewer than 14 non-null observations", () => {
    const rows = [
      ...constantRows(13, 50),
      ...constantRows(15, null),
    ];
    const r = computeBaseline(rows);
    expect(r.nObservations).toBe(13);
    expect(r.lowConfidence).toBe(true);
  });

  it("does NOT flag lowConfidence at exactly 14 observations", () => {
    const rows = [
      ...constantRows(14, 50),
      ...constantRows(14, null),
    ];
    const r = computeBaseline(rows);
    expect(r.nObservations).toBe(14);
    expect(r.lowConfidence).toBe(false);
  });
});

describe("computeDeviation", () => {
  it("returns null deltas when today's value is null", () => {
    const baseline = computeBaseline(constantRows(28, 60));
    const d = computeDeviation(null, baseline);
    expect(d.deltaAbsolute).toBeNull();
    expect(d.deltaPercent).toBeNull();
    expect(d.todayValue).toBeNull();
  });

  it("returns null deltas when baseline median is null", () => {
    const baseline = computeBaseline([]);
    const d = computeDeviation(60, baseline);
    expect(d.deltaAbsolute).toBeNull();
    expect(d.deltaPercent).toBeNull();
  });

  it("computes signed delta and percent (today below baseline)", () => {
    const baseline = computeBaseline(constantRows(28, 100));
    const d = computeDeviation(86, baseline);
    expect(d.deltaAbsolute).toBe(-14);
    expect(d.deltaPercent).toBeCloseTo(-14, 6);
  });

  it("computes signed delta and percent (today above baseline)", () => {
    const baseline = computeBaseline(constantRows(28, 50));
    const d = computeDeviation(56, baseline);
    expect(d.deltaAbsolute).toBe(6);
    expect(d.deltaPercent).toBeCloseTo(12, 6);
  });

  it("returns null deltaPercent when baseline is exactly 0", () => {
    const baseline = computeBaseline(constantRows(28, 0));
    const d = computeDeviation(0, baseline);
    expect(d.deltaAbsolute).toBe(0);
    expect(d.deltaPercent).toBeNull();
  });
});

describe("computeSleepDebt — user-relative (no fake universal target)", () => {
  it("returns null debt when 28d window has no observations", () => {
    const r = computeSleepDebt(constantRows(7, null), constantRows(28, null));
    expect(r.debtMinutes).toBeNull();
    expect(r.baselineMedianMinutes).toBeNull();
    expect(r.lowConfidence).toBe(true);
  });

  it("zero debt when last 7 days match the 28d median exactly", () => {
    const r = computeSleepDebt(constantRows(7, 450), constantRows(28, 450));
    expect(r.baselineMedianMinutes).toBe(450);
    expect(r.debtMinutes).toBe(0);
    expect(r.lowConfidence).toBe(false);
  });

  it("positive debt when recent sleep is shorter than baseline", () => {
    // baseline 450, recent 7 days at 390 → debt = 7 * (450 - 390) = +420 min.
    const r = computeSleepDebt(constantRows(7, 390), constantRows(28, 450));
    expect(r.debtMinutes).toBe(420);
    expect(r.recentNObservations).toBe(7);
  });

  it("negative debt (surplus) when recent sleep exceeds baseline", () => {
    // baseline 450, recent 7 days at 510 → debt = 7 * (450 - 510) = -420 min.
    const r = computeSleepDebt(constantRows(7, 510), constantRows(28, 450));
    expect(r.debtMinutes).toBe(-420);
  });

  it("scales observed debt up to a 7-day equivalent when recent coverage is partial", () => {
    // Recent: 5 of 7 nights at 390, 2 null. baseline 450.
    // observed = 5 * (450 - 390) = 300; scaled = 300 * (7/5) = 420.
    // Per post-Phase-6 design review MUST-FIX #2: missing wear must
    // not under-report debt — otherwise skipping the watch looks like
    // better recovery.
    const recent = [
      row("2026-05-04", 390),
      row("2026-05-05", 390),
      row("2026-05-06", null),
      row("2026-05-07", 390),
      row("2026-05-08", 390),
      row("2026-05-09", null),
      row("2026-05-10", 390),
    ];
    const r = computeSleepDebt(recent, constantRows(28, 450));
    expect(r.recentNObservations).toBe(5);
    expect(r.debtMinutes).toBe(420);
    expect(r.lowConfidence).toBe(true); // partial coverage flags low confidence
  });

  it("flags lowConfidence when recent coverage is anything less than 7 nights", () => {
    // 6 of 7 nights observed, baseline solid → still flag low confidence on
    // the recent-coverage axis even though the baseline axis is fine.
    const recent = [
      row("2026-05-04", 420), row("2026-05-05", 420),
      row("2026-05-06", null), row("2026-05-07", 420),
      row("2026-05-08", 420), row("2026-05-09", 420),
      row("2026-05-10", 420),
    ];
    const r = computeSleepDebt(recent, constantRows(28, 450));
    expect(r.recentNObservations).toBe(6);
    expect(r.lowConfidence).toBe(true);
  });

  it("flags lowConfidence when 28d baseline has fewer than 14 observations", () => {
    const r = computeSleepDebt(
      constantRows(7, 420),
      [...constantRows(13, 450), ...constantRows(15, null)],
    );
    expect(r.baselineNObservations).toBe(13);
    expect(r.lowConfidence).toBe(true);
  });

  it("flags lowConfidence when recent 7d has zero observations", () => {
    const r = computeSleepDebt(constantRows(7, null), constantRows(28, 450));
    expect(r.recentNObservations).toBe(0);
    expect(r.lowConfidence).toBe(true);
  });
});
