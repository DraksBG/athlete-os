import { gt } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { sessions, users, verifications } from "@/server/db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_EMAIL,
} from "@/server/db/test-helpers";

import { auth } from "./index";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const reachable = await isPostgresReachable();

// Per a design review (after the launch-blocker fix to the drizzle
// adapter wiring): assert that Better Auth can actually drive an end-to-end
// magic-link signin against the configured drizzle schema. The pre-existing
// route tests only exercise the rejection path, which is why two distinct
// schema-wiring bugs (singular schema-key + bogus `fields:` overrides)
// shipped silently. This test fails immediately if either is re-introduced.

describe.skipIf(!reachable)("better-auth ↔ drizzle schema wiring", () => {
  let env: TestEnv;
  const originalOwner = process.env.ATHLETEOS_OWNER_EMAIL;

  beforeAll(async () => {
    env = await createTestDb();
  });

  beforeEach(async () => {
    process.env.ATHLETEOS_OWNER_EMAIL = TEST_OWNER_EMAIL;
    // createTestDb truncates + seeds the test owner row; we still need to
    // wipe verifications + sessions between tests in this file so each
    // signin starts clean.
    await env.db.delete(sessions);
    await env.db.delete(verifications);
  });

  afterEach(() => {
    if (originalOwner === undefined) delete process.env.ATHLETEOS_OWNER_EMAIL;
    else process.env.ATHLETEOS_OWNER_EMAIL = originalOwner;
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("signInMagicLink against the owner email creates one verification row with future expiresAt", async () => {
    const before = new Date();

    const result = await auth.api.signInMagicLink({
      body: { email: TEST_OWNER_EMAIL, callbackURL: "/" },
      headers: new Headers({ "content-type": "application/json" }),
    });
    expect(result).toEqual({ status: true });

    // Verification row written via the drizzle adapter using the
    // current (post-fix) schema-key + JS-property-name lookup. If the
    // adapter wiring is wrong, the signInMagicLink call above throws
    // 500 and we never reach this assertion. We assert structural shape
    // (one row, future expiresAt, both string fields populated) rather
    // than exact identifier/value content — Better Auth's magic-link
    // plugin tokenises both sides and the layout could shift across
    // patch versions without affecting correctness.
    const rows = await env.db
      .select()
      .from(verifications)
      .where(gt(verifications.expiresAt, before));
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.identifier.length).toBeGreaterThan(0);
    expect(row.value.length).toBeGreaterThan(0);
    expect(row.expiresAt.getTime()).toBeGreaterThan(before.getTime());

    // The pre-existing user row stays untouched — magic-link does not
    // create a new user when `disableSignUp: true` is set.
    const userRows = await env.db.select().from(users);
    expect(userRows).toHaveLength(1);
    expect(userRows[0]!.email).toBe(TEST_OWNER_EMAIL);
  });
});
