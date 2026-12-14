import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, isPostgresReachable } from "../db/test-helpers";
import { seedOwner } from "./seed-owner";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const reachable = await isPostgresReachable();

describe.skipIf(!reachable)("seedOwner", () => {
  let env: TestEnv;
  const originalEnv = process.env.ATHLETEOS_OWNER_EMAIL;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterEach(async () => {
    if (originalEnv === undefined) delete process.env.ATHLETEOS_OWNER_EMAIL;
    else process.env.ATHLETEOS_OWNER_EMAIL = originalEnv;
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("creates the owner row with a normalized email when it doesn't exist", async () => {
    process.env.ATHLETEOS_OWNER_EMAIL = "  Owner@Example.COM ";
    // createTestDb truncates and pre-seeds a TEST_OWNER_USER_ID row with a
    // different email — that won't match the env, so seedOwner will create
    // a fresh row.
    const result = await seedOwner(env.db);
    expect(result.email).toBe("owner@example.com");
    expect(result.created).toBe(true);
    expect(result.userId).toMatch(/^owner-/);
  });

  it("is idempotent — second invocation returns the same row, created=false", async () => {
    process.env.ATHLETEOS_OWNER_EMAIL = "owner@example.com";
    const first = await seedOwner(env.db);
    const second = await seedOwner(env.db);
    expect(second.userId).toBe(first.userId);
    expect(second.created).toBe(false);
  });

  it("throws when ATHLETEOS_OWNER_EMAIL is missing", async () => {
    delete process.env.ATHLETEOS_OWNER_EMAIL;
    await expect(seedOwner(env.db)).rejects.toThrow(/ATHLETEOS_OWNER_EMAIL/);
  });
});
