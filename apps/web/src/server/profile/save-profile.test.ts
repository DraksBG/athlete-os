import type { ProfileInput } from "@athleteos/schemas/profile";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AuthSession } from "../auth";
import { athleteProfiles } from "../db/schema";
import {
  TEST_OWNER_USER_ID,
  createTestDb,
  isPostgresReachable,
} from "../db/test-helpers";
import { readProfileCore, saveProfileCore } from "./save-profile";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const reachable = await isPostgresReachable();

const stubSession: AuthSession = {
  session: {
    id: "stub-session-id",
    userId: TEST_OWNER_USER_ID,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    token: "stub-token",
  },
  user: {
    id: TEST_OWNER_USER_ID,
    email: "owner@athleteos.test",
    name: "Test Owner",
    emailVerified: true,
  },
};

const baseInput: ProfileInput = {
  heightCm: 178,
  trainingGoal: "build_endurance",
  experienceLevel: "advanced",
  preferredTrainingDays: ["mon", "wed", "fri"],
  preferredStrengthDays: ["tue", "thu"],
  preferredRunDays: ["mon", "wed", "sat"],
};

const sessionDep = () => Promise.resolve(stubSession);
const failingSessionDep = () => Promise.reject(new Error("no session"));

describe.skipIf(!reachable)("saveProfileCore", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("returns unauthorized when getSession rejects", async () => {
    const result = await saveProfileCore(baseInput, {
      db: env.db,
      getSession: failingSessionDep,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("unauthorized");
  });

  it("returns validation error for malformed input", async () => {
    const bad = { ...baseInput, heightCm: 50 };
    const result = await saveProfileCore(bad as ProfileInput, {
      db: env.db,
      getSession: sessionDep,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("validation");
  });

  it("creates the profile row and sets completed_at", async () => {
    const result = await saveProfileCore(baseInput, {
      db: env.db,
      getSession: sessionDep,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.userId).toBe(TEST_OWNER_USER_ID);

    const rows = await env.db
      .select()
      .from(athleteProfiles)
      .where(eq(athleteProfiles.userId, TEST_OWNER_USER_ID));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.heightCm).toBe(178);
    expect(rows[0]?.trainingGoal).toBe("build_endurance");
    expect(rows[0]?.preferredTrainingDays).toEqual(["mon", "wed", "fri"]);
    expect(rows[0]?.completedAt).toBeInstanceOf(Date);
  });

  it("upserts on second save (idempotent — one row per user)", async () => {
    const updated: ProfileInput = {
      ...baseInput,
      heightCm: 179,
      trainingGoal: "compete",
      currentWeightKg: 75,
    };
    const result = await saveProfileCore(updated, {
      db: env.db,
      getSession: sessionDep,
    });
    expect(result.ok).toBe(true);

    const rows = await env.db
      .select()
      .from(athleteProfiles)
      .where(eq(athleteProfiles.userId, TEST_OWNER_USER_ID));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.heightCm).toBe(179);
    expect(rows[0]?.trainingGoal).toBe("compete");
    expect(rows[0]?.currentWeightKg).toBe(75);
  });
});

describe.skipIf(!reachable)("readProfileCore", () => {
  let env: TestEnv;

  beforeAll(async () => {
    env = await createTestDb();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  it("returns null before any profile is saved", async () => {
    const r = await readProfileCore({ db: env.db, getSession: sessionDep });
    expect(r).toBeNull();
  });

  it("returns the saved row after save", async () => {
    await saveProfileCore(baseInput, { db: env.db, getSession: sessionDep });
    const r = await readProfileCore({ db: env.db, getSession: sessionDep });
    expect(r).not.toBeNull();
    expect(r?.heightCm).toBe(178);
  });
});
