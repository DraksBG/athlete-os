import { describe, expect, it } from "vitest";

import { localMidnightDaysBefore, resolveToday } from "./today";

describe("resolveToday", () => {
  it("falls back to UTC when tz is null/empty/whitespace", () => {
    const now = new Date("2026-05-10T18:30:00Z");
    expect(resolveToday(now, null).tz).toBe("UTC");
    expect(resolveToday(now, "").tz).toBe("UTC");
    expect(resolveToday(now, "   ").tz).toBe("UTC");
  });

  it("computes UTC bounds for UTC-fallback case", () => {
    const now = new Date("2026-05-10T18:30:00Z");
    const r = resolveToday(now, null);
    expect(r.localDate).toBe("2026-05-10");
    expect(r.startOfTodayUtc.toISOString()).toBe("2026-05-10T00:00:00.000Z");
    expect(r.endOfTodayUtc.toISOString()).toBe("2026-05-11T00:00:00.000Z");
  });

  it("uses athlete tz for local date and bounds", () => {
    // 23:30 UTC on May 10 → already May 11 in Sofia (UTC+3 in May, DST).
    const now = new Date("2026-05-10T23:30:00Z");
    const r = resolveToday(now, "Europe/Sofia");
    expect(r.localDate).toBe("2026-05-11");
    // Local midnight May 11 in Sofia (UTC+3) = 21:00 UTC on May 10.
    expect(r.startOfTodayUtc.toISOString()).toBe("2026-05-10T21:00:00.000Z");
    expect(r.endOfTodayUtc.toISOString()).toBe("2026-05-11T21:00:00.000Z");
  });

  it("handles a tz west of UTC near midnight", () => {
    // 03:30 UTC on May 11 → 23:30 May 10 in New York (EDT, UTC-4 in May).
    const now = new Date("2026-05-11T03:30:00Z");
    const r = resolveToday(now, "America/New_York");
    expect(r.localDate).toBe("2026-05-10");
    expect(r.startOfTodayUtc.toISOString()).toBe("2026-05-10T04:00:00.000Z");
    expect(r.endOfTodayUtc.toISOString()).toBe("2026-05-11T04:00:00.000Z");
  });

  it("handles US 'spring forward' DST day boundaries (March 8 2026)", () => {
    // March 8 2026 in NY: clocks jump 02:00 EST → 03:00 EDT.
    // Local midnight is unambiguous (still EST), local end-of-day is EDT.
    const now = new Date("2026-03-08T15:00:00Z"); // 11:00 EDT after the jump
    const r = resolveToday(now, "America/New_York");
    expect(r.localDate).toBe("2026-03-08");
    // Midnight EST = UTC-5 → 05:00 UTC.
    expect(r.startOfTodayUtc.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    // Midnight EDT next day = UTC-4 → 04:00 UTC.
    expect(r.endOfTodayUtc.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    // The spring-forward day is 23 hours long.
    const lengthHours =
      (r.endOfTodayUtc.getTime() - r.startOfTodayUtc.getTime()) / (60 * 60 * 1000);
    expect(lengthHours).toBe(23);
  });

  it("handles US 'fall back' DST day (November 1 2026, 25-hour day)", () => {
    const now = new Date("2026-11-01T18:00:00Z"); // 13:00 EST after fall-back
    const r = resolveToday(now, "America/New_York");
    expect(r.localDate).toBe("2026-11-01");
    // Midnight EDT = UTC-4 → 04:00 UTC.
    expect(r.startOfTodayUtc.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    // Midnight EST next day = UTC-5 → 05:00 UTC.
    expect(r.endOfTodayUtc.toISOString()).toBe("2026-11-02T05:00:00.000Z");
    const lengthHours =
      (r.endOfTodayUtc.getTime() - r.startOfTodayUtc.getTime()) / (60 * 60 * 1000);
    expect(lengthHours).toBe(25);
  });

  it("throws for invalid tz strings", () => {
    expect(() => resolveToday(new Date(), "Atlantis/Underwater")).toThrow(
      /Invalid timezone/,
    );
  });

  describe("localMidnightDaysBefore — local-calendar arithmetic across DST", () => {
    it("returns local-midnight UTC instant for n calendar days before today (UTC tz)", () => {
      const today = resolveToday(new Date("2026-05-10T18:00:00Z"), null);
      const r = localMidnightDaysBefore(today, 6);
      // 6 calendar days before May 10 in UTC = May 4 00:00 UTC.
      expect(r.toISOString()).toBe("2026-05-04T00:00:00.000Z");
    });

    it("crosses month boundaries via Date.UTC overflow handling", () => {
      const today = resolveToday(new Date("2026-05-03T18:00:00Z"), null);
      const r = localMidnightDaysBefore(today, 6);
      // 6 days before May 3 = April 27.
      expect(r.toISOString()).toBe("2026-04-27T00:00:00.000Z");
    });

    it("DST spring-forward inside the 7-day window — 7 local days span 167 wall-hours", () => {
      // today = March 14 in NY (post-spring-forward); 7-day window ends Mar 15 00:00 EDT.
      // Window start = midnight Mar 8 in NY (still EST → 05:00 UTC).
      // Naive 7*24h = 168h would have started at March 8 04:00 UTC, including one
      // wrong hour pre-transition. Local-calendar arithmetic gives 05:00 UTC.
      const today = resolveToday(new Date("2026-03-14T18:00:00Z"), "America/New_York");
      const start = localMidnightDaysBefore(today, 6);
      expect(today.localDate).toBe("2026-03-14");
      expect(start.toISOString()).toBe("2026-03-08T05:00:00.000Z");
      // The local-calendar "today" end is March 15 00:00 EDT = March 15 04:00 UTC.
      const elapsedHours =
        (today.endOfTodayUtc.getTime() - start.getTime()) / (60 * 60 * 1000);
      expect(elapsedHours).toBe(7 * 24 - 1); // spring-forward → 167 wall-clock hours
    });

    it("DST fall-back inside the 7-day window — 7 local days span 169 wall-hours", () => {
      // today = November 1 (the fall-back day) in NY. 6 days before = October 26 EDT.
      // Window: Oct 26 00:00 EDT (04:00 UTC) → Nov 2 00:00 EST (05:00 UTC) = 169h.
      const today = resolveToday(new Date("2026-11-01T18:00:00Z"), "America/New_York");
      const start = localMidnightDaysBefore(today, 6);
      expect(today.localDate).toBe("2026-11-01");
      expect(start.toISOString()).toBe("2026-10-26T04:00:00.000Z");
      const elapsedHours =
        (today.endOfTodayUtc.getTime() - start.getTime()) / (60 * 60 * 1000);
      expect(elapsedHours).toBe(7 * 24 + 1); // fall-back → 169 wall-clock hours
    });

    it("works for half-hour-offset zones (Asia/Kolkata = UTC+5:30, no DST)", () => {
      const today = resolveToday(new Date("2026-05-10T22:00:00Z"), "Asia/Kolkata");
      // 22:00 UTC = 03:30 May 11 IST → localDate = "2026-05-11".
      expect(today.localDate).toBe("2026-05-11");
      // Local midnight May 11 IST = 18:30 UTC May 10.
      expect(today.startOfTodayUtc.toISOString()).toBe("2026-05-10T18:30:00.000Z");
      const start = localMidnightDaysBefore(today, 6);
      // 6 local days before = May 5 00:00 IST = May 4 18:30 UTC.
      expect(start.toISOString()).toBe("2026-05-04T18:30:00.000Z");
    });

    it("works for the 45-minute offset zone (Pacific/Chatham = UTC+12:45 in NZDT)", () => {
      // November in NZ = NZDT (+13:45 from UTC, since Chatham is +13 base + summer +0:45... wait
      // Chatham is UTC+12:45 standard, UTC+13:45 daylight. Let's pick standard time July.
      const today = resolveToday(new Date("2026-07-10T11:00:00Z"), "Pacific/Chatham");
      // 11:00 UTC + 12:45 = 23:45 local July 10 → localDate = "2026-07-10"
      expect(today.localDate).toBe("2026-07-10");
      expect(today.startOfTodayUtc.toISOString()).toBe("2026-07-09T11:15:00.000Z");
    });
  });
});
