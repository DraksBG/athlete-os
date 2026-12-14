import { describe, expect, it } from "vitest";

import { buildWindow } from "./windows";

describe("buildWindow", () => {
  it("returns inclusive [today - (n-1), today] in athlete TZ", () => {
    const w = buildWindow(new Date("2026-05-10T18:00:00Z"), "Europe/Sofia", 28);
    expect(w.toDate).toBe("2026-05-10");
    expect(w.fromDate).toBe("2026-04-13"); // 27 days before May 10
    expect(w.tz).toBe("Europe/Sofia");
  });

  it("uses UTC fallback when tz is null", () => {
    const w = buildWindow(new Date("2026-05-10T18:00:00Z"), null, 7);
    expect(w.fromDate).toBe("2026-05-04");
    expect(w.toDate).toBe("2026-05-10");
    expect(w.tz).toBe("UTC");
  });

  it("crosses month boundaries via local-calendar arithmetic", () => {
    const w = buildWindow(new Date("2026-05-03T18:00:00Z"), null, 28);
    expect(w.toDate).toBe("2026-05-03");
    expect(w.fromDate).toBe("2026-04-06"); // 27 days before May 3
  });

  it("windowDays=1 gives a single-day window (today only)", () => {
    const w = buildWindow(new Date("2026-05-10T18:00:00Z"), null, 1);
    expect(w.fromDate).toBe("2026-05-10");
    expect(w.toDate).toBe("2026-05-10");
  });

  it("DST inside window: NY fall-back day still produces 7 calendar days", () => {
    // November 1 in NY = fall-back. 7-day window starts October 26 EDT.
    const w = buildWindow(new Date("2026-11-01T18:00:00Z"), "America/New_York", 7);
    expect(w.toDate).toBe("2026-11-01");
    expect(w.fromDate).toBe("2026-10-26");
  });
});
