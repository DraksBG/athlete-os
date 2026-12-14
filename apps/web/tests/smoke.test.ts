import { describe, it, expect } from "vitest";

/**
 * Phase 0 smoke test: proves the test runner boots and resolves the workspace
 * schemas package. Real test suites (analytics, recommendation, ingest, ai)
 * land in their respective phases.
 */
describe("Phase 0 smoke", () => {
  it("runs", () => {
    expect(1 + 1).toBe(2);
  });

  it("can import shared schemas", async () => {
    const schemas = await import("@athleteos/schemas");
    expect(schemas.placeholder).toBe("athleteos");
  });
});
