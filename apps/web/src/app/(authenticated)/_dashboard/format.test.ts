import { describe, expect, it } from "vitest";

import {
  formatBpm,
  formatDuration,
  formatKm,
  formatLocalDate,
  freshnessLabel,
} from "./format";

describe("dashboard formatters", () => {
  it("formatKm renders meters as kilometres with a 1-digit precision", () => {
    expect(formatKm(8000)).toBe("8.0 km");
    expect(formatKm(12345)).toBe("12.3 km");
    expect(formatKm(0)).toBe("0.0 km");
    expect(formatKm(null)).toBe("—");
    expect(formatKm(undefined)).toBe("—");
  });

  it("formatDuration handles sub-hour vs multi-hour", () => {
    expect(formatDuration(45)).toBe("0m"); // 45s floors to 0 whole minutes
    expect(formatDuration(60 * 35)).toBe("35m");
    expect(formatDuration(60 * 90)).toBe("1h 30m");
    expect(formatDuration(60 * 60 * 7 + 60 * 5)).toBe("7h 05m");
    expect(formatDuration(null)).toBe("—");
  });

  it("formatBpm appends the unit", () => {
    expect(formatBpm(52)).toBe("52 bpm");
    expect(formatBpm(null)).toBe("—");
  });

  it("formatLocalDate yields a YYYY-MM-DD slice", () => {
    expect(formatLocalDate("2026-05-10T12:00:00Z")).toBe("2026-05-10");
    expect(formatLocalDate(new Date("2026-05-10T00:00:00Z"))).toBe("2026-05-10");
    expect(formatLocalDate("not-a-date")).toBe("—");
  });

  describe("freshnessLabel", () => {
    const now = new Date("2026-05-10T12:00:00Z");

    it("returns null for missing fetchedAt", () => {
      expect(freshnessLabel(null, now)).toBeNull();
      expect(freshnessLabel(undefined, now)).toBeNull();
    });

    it("renders 'just now' inside the first hour", () => {
      const l = freshnessLabel(new Date("2026-05-10T11:30:00Z"), now);
      expect(l?.text).toBe("just now");
      expect(l?.stale).toBe(false);
    });

    it("renders hours within the same day", () => {
      const l = freshnessLabel(new Date("2026-05-10T07:00:00Z"), now);
      expect(l?.text).toBe("5h ago");
      expect(l?.stale).toBe(false);
    });

    it("renders day-count and is not stale at 2 days", () => {
      const l = freshnessLabel(new Date("2026-05-08T12:00:00Z"), now);
      expect(l?.text).toBe("2 days ago");
      expect(l?.stale).toBe(false);
    });

    it("flags stale=true past 2 days", () => {
      const l = freshnessLabel(new Date("2026-05-07T12:00:00Z"), now);
      expect(l?.text).toBe("3 days ago");
      expect(l?.stale).toBe(true);
    });
  });
});
