import { describe, expect, it } from "vitest";

import { parseProfileFormData } from "./_parse-form";

function fd(entries: Array<[string, string]>): FormData {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

describe("parseProfileFormData", () => {
  it("parses the minimal required set", () => {
    const r = parseProfileFormData(
      fd([
        ["heightCm", "178"],
        ["trainingGoal", "build_endurance"],
        ["experienceLevel", "advanced"],
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.heightCm).toBe(178);
    expect(r.input.trainingGoal).toBe("build_endurance");
    expect(r.input.preferredTrainingDays).toEqual([]);
  });

  it("collects multi-checkbox weekday selections", () => {
    const r = parseProfileFormData(
      fd([
        ["heightCm", "178"],
        ["trainingGoal", "compete"],
        ["experienceLevel", "elite"],
        ["preferredRunDays", "mon"],
        ["preferredRunDays", "wed"],
        ["preferredRunDays", "fri"],
        ["preferredStrengthDays", "tue"],
        ["preferredStrengthDays", "thu"],
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.preferredRunDays).toEqual(["mon", "wed", "fri"]);
    expect(r.input.preferredStrengthDays).toEqual(["tue", "thu"]);
  });

  it("flags missing required fields", () => {
    const r = parseProfileFormData(fd([]));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.join("\n")).toMatch(/heightCm/);
    expect(r.issues.join("\n")).toMatch(/trainingGoal/);
    expect(r.issues.join("\n")).toMatch(/experienceLevel/);
  });

  it("flags out-of-range height via Zod after primitive parse", () => {
    const r = parseProfileFormData(
      fd([
        ["heightCm", "1"],
        ["trainingGoal", "compete"],
        ["experienceLevel", "elite"],
      ]),
    );
    expect(r.ok).toBe(false);
  });

  it("ignores unknown weekday values", () => {
    const r = parseProfileFormData(
      fd([
        ["heightCm", "178"],
        ["trainingGoal", "compete"],
        ["experienceLevel", "elite"],
        ["preferredRunDays", "funday"],
        ["preferredRunDays", "mon"],
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.preferredRunDays).toEqual(["mon"]);
  });

  it("treats blank strings as null for optional numbers", () => {
    const r = parseProfileFormData(
      fd([
        ["heightCm", "178"],
        ["trainingGoal", "build_endurance"],
        ["experienceLevel", "advanced"],
        ["currentWeightKg", ""],
        ["targetWeightKg", "  "],
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.currentWeightKg).toBeNull();
    expect(r.input.targetWeightKg).toBeNull();
  });
});
