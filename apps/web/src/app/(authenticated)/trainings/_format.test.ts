import { describe, expect, it } from "vitest";

import {
  formatDistanceKm,
  formatDuration,
  formatHr,
  formatNumber,
  formatPace,
  formatType,
} from "./_format";

describe("trainings formatters", () => {
  it("formatDuration handles hours / minutes / seconds / null", () => {
    expect(formatDuration(3661)).toBe("1h 1m");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatDuration(540)).toBe("9m");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0)).toBe("—");
  });

  it("formatDistanceKm divides by 1000 and rounds to 2 decimals", () => {
    expect(formatDistanceKm(12345)).toBe("12.35 km");
    expect(formatDistanceKm(500)).toBe("0.50 km");
    expect(formatDistanceKm(null)).toBe("—");
  });

  it("formatPace formats sec/km as M:SS /km with zero-padded seconds", () => {
    expect(formatPace(270)).toBe("4:30 /km");
    expect(formatPace(305)).toBe("5:05 /km");
    expect(formatPace(null)).toBe("—");
    expect(formatPace(-5)).toBe("—");
  });

  it("formatHr rounds + appends bpm; null → em dash", () => {
    expect(formatHr(152.4)).toBe("152 bpm");
    expect(formatHr(null)).toBe("—");
  });

  it("formatNumber rounds to 1 decimal + appends suffix", () => {
    expect(formatNumber(245.456, " TL")).toBe("245.5 TL");
    expect(formatNumber(null)).toBe("—");
  });

  it("formatType maps known types and humanizes unknowns", () => {
    expect(formatType("running")).toBe("Run");
    expect(formatType("treadmill_running")).toBe("Treadmill");
    expect(formatType("kayaking")).toBe("kayaking");
    expect(formatType("trail_running")).toBe("trail running");
  });
});
