import { describe, it, expect } from "vitest";

import { resolveToday } from "../dashboard/today";
import {
  acwr,
  dailyTrainingSeries,
  hardDaySpacing,
  weeklyVolumeChange,
  windowedLoadSum,
  type ActivityRow,
} from "./load";

const NY = "America/New_York";

function makeActivity(p: Partial<ActivityRow>): ActivityRow {
  return {
    startedAt: new Date("2026-05-10T12:00:00Z"),
    type: "running",
    trainingLoad: null,
    distanceMeters: null,
    durationSeconds: null,
    aerobicTrainingEffect: null,
    avgPaceSecPerKm: null,
    avgHr: null,
    ...p,
  };
}

describe("dailyTrainingSeries", () => {
  it("returns one zero-filled point per day in window for empty input", () => {
    const today = resolveToday(new Date("2026-05-10T12:00:00Z"), "UTC");
    const series = dailyTrainingSeries([], today, 7);
    expect(series).toHaveLength(7);
    expect(series[0]?.date).toBe("2026-05-04");
    expect(series[6]?.date).toBe("2026-05-10");
    expect(series.every((p) => p.load === 0 && p.distanceMeters === 0 && p.activityCount === 0))
      .toBe(true);
    expect(series.every((p) => p.isHardDay === false)).toBe(true);
  });

  it("sums load and distance per athlete-local day, treating null as 0", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [
        makeActivity({
          startedAt: new Date("2026-05-10T08:00:00Z"),
          trainingLoad: 50,
          distanceMeters: 8000,
        }),
        makeActivity({
          startedAt: new Date("2026-05-10T17:00:00Z"),
          trainingLoad: null, // null → treated as 0
          distanceMeters: 2000,
        }),
        makeActivity({
          startedAt: new Date("2026-05-09T07:00:00Z"),
          trainingLoad: 30,
          distanceMeters: 5000,
        }),
      ],
      today,
      7,
    );
    const today10 = series.find((p) => p.date === "2026-05-10")!;
    const yest = series.find((p) => p.date === "2026-05-09")!;
    expect(today10.load).toBe(50);
    expect(today10.distanceMeters).toBe(10000);
    expect(today10.activityCount).toBe(2);
    expect(yest.load).toBe(30);
    expect(yest.activityCount).toBe(1);
  });

  it("bins by athlete-local midnight (Sofia tz)", () => {
    // 2026-05-10T22:30Z = 2026-05-11T01:30 in Sofia.
    const today = resolveToday(new Date("2026-05-11T08:00:00Z"), "Europe/Sofia");
    const series = dailyTrainingSeries(
      [
        makeActivity({
          startedAt: new Date("2026-05-10T22:30:00Z"),
          trainingLoad: 40,
        }),
      ],
      today,
      3,
    );
    const may10 = series.find((p) => p.date === "2026-05-10");
    const may11 = series.find((p) => p.date === "2026-05-11");
    expect(may10?.load).toBe(0);
    expect(may11?.load).toBe(40);
  });

  it("flags isHardDay when any activity that day has TE≥4 OR TL≥75", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [
        makeActivity({
          startedAt: new Date("2026-05-10T08:00:00Z"),
          aerobicTrainingEffect: 4.1, // TE trigger
          trainingLoad: 30,
        }),
        makeActivity({
          startedAt: new Date("2026-05-09T08:00:00Z"),
          aerobicTrainingEffect: 2.0,
          trainingLoad: 80, // TL trigger
        }),
        makeActivity({
          startedAt: new Date("2026-05-08T08:00:00Z"),
          aerobicTrainingEffect: 2.5,
          trainingLoad: 40, // neither
        }),
      ],
      today,
      7,
    );
    expect(series.find((p) => p.date === "2026-05-10")?.isHardDay).toBe(true);
    expect(series.find((p) => p.date === "2026-05-09")?.isHardDay).toBe(true);
    expect(series.find((p) => p.date === "2026-05-08")?.isHardDay).toBe(false);
  });

  it("handles DST spring-forward inside window correctly (NY)", () => {
    // March 8 2026 is spring-forward in NY. Series ending March 9 spans March 7-9.
    const today = resolveToday(new Date("2026-03-09T17:00:00Z"), NY);
    const series = dailyTrainingSeries([], today, 3);
    expect(series.map((p) => p.date)).toEqual(["2026-03-07", "2026-03-08", "2026-03-09"]);
  });

  it("excludes activities outside the window", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [
        makeActivity({
          startedAt: new Date("2026-05-01T08:00:00Z"), // 9 days before window
          trainingLoad: 999,
        }),
      ],
      today,
      7,
    );
    expect(series.every((p) => p.load === 0)).toBe(true);
  });
});

describe("windowedLoadSum", () => {
  it("sums the last N days of the series", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [
        makeActivity({ startedAt: new Date("2026-05-04T08:00:00Z"), trainingLoad: 10 }),
        makeActivity({ startedAt: new Date("2026-05-08T08:00:00Z"), trainingLoad: 20 }),
        makeActivity({ startedAt: new Date("2026-05-10T08:00:00Z"), trainingLoad: 30 }),
      ],
      today,
      28,
    );
    // Last 7 days = 5/4..5/10. 5/4=10, 5/8=20, 5/10=30 → 60.
    expect(windowedLoadSum(series, 7)).toBe(60);
  });

  it("returns 0 when N exceeds series length", () => {
    expect(windowedLoadSum([], 7)).toBe(0);
  });
});

describe("acwr", () => {
  it("computes acute=sum(7d)/7, chronic=sum(28d)/28, ratio=acute/chronic", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      // 28 days at load=50 each via 28 single activities, plus a recent spike.
      [
        ...Array.from({ length: 28 }, (_, i) =>
          makeActivity({
            startedAt: new Date(Date.UTC(2026, 3, 13 + i, 8, 0, 0)),
            trainingLoad: 50,
          }),
        ),
      ],
      today,
      28,
    );
    const result = acwr(series);
    // chronic = 28*50/28 = 50, acute = 7*50/7 = 50, ratio = 1.0
    expect(result.acute7d).toBe(50);
    expect(result.chronic28d).toBe(50);
    expect(result.ratio).toBeCloseTo(1.0, 5);
  });

  it("returns ratio=null when chronic load is 0 (divide-by-zero)", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries([], today, 28);
    const result = acwr(series);
    expect(result.acute7d).toBe(0);
    expect(result.chronic28d).toBe(0);
    expect(result.ratio).toBeNull();
  });

  it("uses zero-filled denominators (NOT observed-days)", () => {
    // Single activity 7 days ago: load=70. Acute should be 70/7=10, chronic 70/28=2.5.
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [makeActivity({ startedAt: new Date("2026-05-04T08:00:00Z"), trainingLoad: 70 })],
      today,
      28,
    );
    const result = acwr(series);
    expect(result.acute7d).toBe(10);
    expect(result.chronic28d).toBe(70 / 28);
    expect(result.ratio).toBeCloseTo(10 / (70 / 28), 5);
  });
});

describe("weeklyVolumeChange", () => {
  it("compares last-7d distance vs prior-7d distance", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    // Last week: 5/4..5/10 → 30km. Prior week: 4/27..5/3 → 20km.
    const series = dailyTrainingSeries(
      [
        makeActivity({ startedAt: new Date("2026-05-04T08:00:00Z"), distanceMeters: 30000 }),
        makeActivity({ startedAt: new Date("2026-04-30T08:00:00Z"), distanceMeters: 20000 }),
      ],
      today,
      14,
    );
    const result = weeklyVolumeChange(series);
    expect(result.thisWeekKm).toBe(30);
    expect(result.lastWeekKm).toBe(20);
    expect(result.deltaKm).toBe(10);
    expect(result.deltaPercent).toBeCloseTo(50, 5);
  });

  it("returns deltaPercent=null when prior week was 0 km", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [makeActivity({ startedAt: new Date("2026-05-08T08:00:00Z"), distanceMeters: 5000 })],
      today,
      14,
    );
    const result = weeklyVolumeChange(series);
    expect(result.thisWeekKm).toBe(5);
    expect(result.lastWeekKm).toBe(0);
    expect(result.deltaKm).toBe(5);
    expect(result.deltaPercent).toBeNull();
  });

  it("requires series of at least 14 days", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const shortSeries = dailyTrainingSeries([], today, 7);
    const result = weeklyVolumeChange(shortSeries);
    expect(result.thisWeekKm).toBe(0);
    expect(result.lastWeekKm).toBe(0);
    expect(result.deltaPercent).toBeNull();
  });
});

describe("hardDaySpacing", () => {
  it("reports daysSinceLastHardDay relative to today", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [
        makeActivity({
          startedAt: new Date("2026-05-08T08:00:00Z"),
          trainingLoad: 80, // hard
        }),
        makeActivity({
          startedAt: new Date("2026-05-04T08:00:00Z"),
          aerobicTrainingEffect: 4.5, // hard
        }),
      ],
      today,
      28,
    );
    const result = hardDaySpacing(series);
    expect(result.daysSinceLastHardDay).toBe(2); // today=5/10, last hard=5/8 → 2
    expect(result.hardDayCountIn28d).toBe(2);
    expect(result.hardDayLookbackDays).toBe(28);
  });

  it("returns daysSinceLastHardDay=null when no hard day in window", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [makeActivity({ startedAt: new Date("2026-05-04T08:00:00Z"), trainingLoad: 30 })],
      today,
      28,
    );
    const result = hardDaySpacing(series);
    expect(result.daysSinceLastHardDay).toBeNull();
    expect(result.hardDayCountIn28d).toBe(0);
  });

  it("counts 0 days since when today is itself a hard day", () => {
    const today = resolveToday(new Date("2026-05-10T18:00:00Z"), "UTC");
    const series = dailyTrainingSeries(
      [makeActivity({ startedAt: new Date("2026-05-10T08:00:00Z"), trainingLoad: 90 })],
      today,
      28,
    );
    const result = hardDaySpacing(series);
    expect(result.daysSinceLastHardDay).toBe(0);
    expect(result.hardDayCountIn28d).toBe(1);
  });
});
