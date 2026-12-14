import { describe, expect, it } from "vitest";

import {
  ageFromDateOfBirth,
  EXPERIENCE_LEVELS,
  profileInputSchema,
  TRAINING_GOALS,
} from "./index";

describe("profileInputSchema", () => {
  const minimal = {
    heightCm: 178,
    trainingGoal: "build_endurance" as const,
    experienceLevel: "advanced" as const,
  };

  it("accepts the minimal required set", () => {
    const r = profileInputSchema.safeParse(minimal);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.preferredTrainingDays).toEqual([]);
      expect(r.data.preferredRunDays).toEqual([]);
    }
  });

  it("rejects missing required fields", () => {
    expect(profileInputSchema.safeParse({}).success).toBe(false);
    expect(
      profileInputSchema.safeParse({ heightCm: 178, trainingGoal: "compete" }).success,
    ).toBe(false);
  });

  it("rejects out-of-range height/weight", () => {
    expect(
      profileInputSchema.safeParse({ ...minimal, heightCm: 50 }).success,
    ).toBe(false);
    expect(
      profileInputSchema.safeParse({ ...minimal, currentWeightKg: 500 }).success,
    ).toBe(false);
  });

  it("rejects unknown enum values", () => {
    expect(
      profileInputSchema.safeParse({ ...minimal, trainingGoal: "win_olympics" }).success,
    ).toBe(false);
    expect(
      profileInputSchema.safeParse({ ...minimal, experienceLevel: "godlike" }).success,
    ).toBe(false);
  });

  it("rejects bad weekday values", () => {
    expect(
      profileInputSchema.safeParse({ ...minimal, preferredRunDays: ["funday"] }).success,
    ).toBe(false);
  });

  it("rejects out-of-range training days / run km", () => {
    expect(
      profileInputSchema.safeParse({ ...minimal, maxWeeklyTrainingDays: 99 }).success,
    ).toBe(false);
    expect(
      profileInputSchema.safeParse({ ...minimal, maxWeeklyRunKm: -1 }).success,
    ).toBe(false);
  });

  it("rejects malformed date_of_birth", () => {
    expect(
      profileInputSchema.safeParse({ ...minimal, dateOfBirth: "not-a-date" }).success,
    ).toBe(false);
    expect(
      profileInputSchema.safeParse({ ...minimal, dateOfBirth: "1700-01-01" }).success,
    ).toBe(false);
  });

  it("rejects unknown extra keys (.strict())", () => {
    const r = profileInputSchema.safeParse({ ...minimal, sneaky: "value" });
    expect(r.success).toBe(false);
  });

  it("covers every defined enum constant", () => {
    for (const goal of TRAINING_GOALS) {
      expect(profileInputSchema.safeParse({ ...minimal, trainingGoal: goal }).success).toBe(true);
    }
    for (const level of EXPERIENCE_LEVELS) {
      expect(profileInputSchema.safeParse({ ...minimal, experienceLevel: level }).success).toBe(true);
    }
  });
});

describe("ageFromDateOfBirth", () => {
  it("computes whole years before/after the birthday", () => {
    const ref = new Date("2026-05-10T00:00:00Z");
    expect(ageFromDateOfBirth("1990-01-01", ref)).toBe(36);
    expect(ageFromDateOfBirth("1990-12-31", ref)).toBe(35);
    expect(ageFromDateOfBirth("1990-05-10", ref)).toBe(36);
    expect(ageFromDateOfBirth("1990-05-11", ref)).toBe(35);
  });

  it("returns null for missing or invalid dob", () => {
    expect(ageFromDateOfBirth(null)).toBeNull();
    expect(ageFromDateOfBirth(undefined)).toBeNull();
    expect(ageFromDateOfBirth("garbage")).toBeNull();
  });
});
