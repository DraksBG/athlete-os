import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { sessions, users, verifications } from "@/server/db/schema";
import { createTestDb, isPostgresReachable } from "@/server/db/test-helpers";

import { authRouteHandler } from "./route";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const reachable = await isPostgresReachable();

// Per post-Phase-4 review (MUST-FIX #1, #2, #11): the route is a
// direct entrypoint anyone can POST to, so we MUST prove that non-owner
// emails fail closed at the route level — no users row, no verification
// row, no sessions row. The route's pre-handler intercept enforces this
// before Better Auth touches the DB.

const SIGN_IN_URL = "http://localhost:3000/api/auth/sign-in/magic-link";

function makeRequest(email: string): Request {
  return new Request(SIGN_IN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, callbackURL: "/" }),
  });
}

describe.skipIf(!reachable)("/api/auth/sign-in/magic-link route guard", () => {
  let env: TestEnv;
  const originalOwner = process.env.ATHLETEOS_OWNER_EMAIL;
  // vitest already sets NODE_ENV='test', and the route handler's prod-secret
  // guard only fires when NODE_ENV==='production'. We don't try to mutate
  // NODE_ENV (vitest installs it as a non-configurable property).

  beforeAll(async () => {
    env = await createTestDb();
  });

  beforeEach(() => {
    process.env.ATHLETEOS_OWNER_EMAIL = "owner@athleteos.test";
  });

  afterEach(async () => {
    if (originalOwner === undefined) delete process.env.ATHLETEOS_OWNER_EMAIL;
    else process.env.ATHLETEOS_OWNER_EMAIL = originalOwner;
    // Reset DB between tests so verification/users/sessions assertions are
    // clean.
    await env.db.delete(sessions);
    await env.db.delete(verifications);
    await env.db.delete(users);
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("rejects non-owner emails with 403", async () => {
    const response = await authRouteHandler(makeRequest("intruder@example.com"));
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error).toMatch(/not authorized/i);
  });

  it("creates NO users / verifications / sessions rows for a rejected email", async () => {
    await authRouteHandler(makeRequest("intruder@example.com"));

    const u = await env.db.select().from(users);
    const v = await env.db.select().from(verifications);
    const s = await env.db.select().from(sessions);
    expect(u).toHaveLength(0);
    expect(v).toHaveLength(0);
    expect(s).toHaveLength(0);
  });

  it("rejects mixed-case variants of non-owner emails", async () => {
    const response = await authRouteHandler(makeRequest("Intruder@EXAMPLE.com"));
    expect(response.status).toBe(403);
  });

  it("rejects requests with malformed JSON with 400", async () => {
    const response = await authRouteHandler(
      new Request(SIGN_IN_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "not-json",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("rejects requests with missing email field with 400", async () => {
    const response = await authRouteHandler(
      new Request(SIGN_IN_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notEmail: "x" }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it("does NOT intercept GET requests to /sign-in/magic-link (passes through)", async () => {
    const response = await authRouteHandler(
      new Request(SIGN_IN_URL, { method: "GET" }),
    );
    // Better Auth either 404s or 405s the GET — we just need to confirm we
    // didn't 403 it ourselves; the intercept only fires on POST.
    expect(response.status).not.toBe(403);
  });

  it("does NOT intercept other auth POST routes (passes through to Better Auth)", async () => {
    // /api/auth/sign-out has nothing to do with our owner allowlist.
    const response = await authRouteHandler(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    // Whatever Better Auth returns is fine; we just need to confirm we
    // didn't 403 it ourselves with a not-authorized error.
    if (response.status === 403) {
      const body = await response.json();
      expect(body.error).not.toMatch(/not authorized/i);
    }
  });
});
