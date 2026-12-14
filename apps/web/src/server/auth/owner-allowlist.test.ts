import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  isOwnerEmail,
  normalizeEmail,
  readOwnerEmail,
} from "./owner-allowlist";

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Foo@BAR.com  ")).toBe("foo@bar.com");
  });
});

describe("readOwnerEmail", () => {
  const original = process.env.ATHLETEOS_OWNER_EMAIL;
  afterEach(() => {
    if (original === undefined) delete process.env.ATHLETEOS_OWNER_EMAIL;
    else process.env.ATHLETEOS_OWNER_EMAIL = original;
  });

  it("returns the normalized owner email", () => {
    process.env.ATHLETEOS_OWNER_EMAIL = "  Owner@Example.COM ";
    expect(readOwnerEmail()).toBe("owner@example.com");
  });

  it("throws when env is missing", () => {
    delete process.env.ATHLETEOS_OWNER_EMAIL;
    expect(() => readOwnerEmail()).toThrow(/ATHLETEOS_OWNER_EMAIL/);
  });
});

describe("isOwnerEmail", () => {
  beforeEach(() => {
    process.env.ATHLETEOS_OWNER_EMAIL = "owner@example.com";
  });

  it("matches mixed-case + whitespace variants of the same address", () => {
    expect(isOwnerEmail("Owner@example.com")).toBe(true);
    expect(isOwnerEmail("OWNER@EXAMPLE.COM")).toBe(true);
    expect(isOwnerEmail("  owner@example.com  ")).toBe(true);
  });

  it("rejects different addresses", () => {
    expect(isOwnerEmail("intruder@example.com")).toBe(false);
  });

  it("accepts an explicit ownerEmail override (used by tests)", () => {
    delete process.env.ATHLETEOS_OWNER_EMAIL;
    expect(isOwnerEmail("foo@bar.com", "foo@bar.com")).toBe(true);
    expect(isOwnerEmail("foo@bar.com", "other@bar.com")).toBe(false);
  });
});
