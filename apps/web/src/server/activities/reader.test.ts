import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { activities } from "@/server/db/schema";
import {
  createTestDb,
  isPostgresReachable,
  TEST_OWNER_USER_ID,
} from "@/server/db/test-helpers";

import { getActivitiesForUser, getActivityForUser } from "./reader";

type TestEnv = Awaited<ReturnType<typeof createTestDb>>;

const reachable = await isPostgresReachable();

const OTHER_USER_ID = "test-other-user";

describe.skipIf(!reachable)("activities reader", () => {
  let env: TestEnv;
  let recentId: string;
  let oldId: string;

  beforeAll(async () => {
    env = await createTestDb();
  });
  afterAll(async () => {
    if (env) await env.cleanup();
  });

  beforeEach(async () => {
    await env.db.delete(activities);
    const recentRows = await env.db
      .insert(activities)
      .values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "g-1",
        type: "running",
        title: "Tempo run",
        startedAt: new Date("2026-05-09T10:00:00Z"),
        endedAt: new Date("2026-05-09T11:00:00Z"),
        durationSeconds: 3600,
        distanceMeters: 12000,
        avgHr: 152,
        maxHr: 178,
        trainingLoad: 245.5,
      })
      .returning({ id: activities.id });
    recentId = recentRows[0]!.id;
    const oldRows = await env.db
      .insert(activities)
      .values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "g-2",
        type: "cycling",
        title: "Long ride",
        startedAt: new Date("2026-05-01T08:00:00Z"),
        endedAt: new Date("2026-05-01T11:00:00Z"),
        durationSeconds: 10800,
        distanceMeters: 85000,
        avgHr: 138,
      })
      .returning({ id: activities.id });
    oldId = oldRows[0]!.id;
  });

  it("returns activities ordered newest-first, scoped to userId", async () => {
    const result = await getActivitiesForUser(env.db, TEST_OWNER_USER_ID, {
      sinceDays: 365,
    });
    expect(result.map((a) => a.id)).toEqual([recentId, oldId]);
    expect(result[0]!.title).toBe("Tempo run");
    expect(result[0]!.distanceMeters).toBe(12000);
    expect(result[0]!.trainingLoad).toBeCloseTo(245.5, 1);
  });

  it("excludes activities outside the sinceDays window", async () => {
    const ancientRows = await env.db
      .insert(activities)
      .values({
        userId: TEST_OWNER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "g-3",
        type: "running",
        title: "Ancient",
        startedAt: new Date(Date.now() - 200 * 24 * 60 * 60 * 1000),
      })
      .returning({ id: activities.id });
    const ancientId = ancientRows[0]!.id;
    const result = await getActivitiesForUser(env.db, TEST_OWNER_USER_ID);
    expect(result.map((a) => a.id)).not.toContain(ancientId);
  });

  it("getActivityForUser returns the row when ids match", async () => {
    const result = await getActivityForUser(env.db, TEST_OWNER_USER_ID, recentId);
    expect(result).not.toBeNull();
    expect(result!.title).toBe("Tempo run");
    expect(result!.distanceMeters).toBe(12000);
  });

  it("getActivityForUser returns null when activity does not exist", async () => {
    const result = await getActivityForUser(
      env.db,
      TEST_OWNER_USER_ID,
      "00000000-0000-0000-0000-000000000000",
    );
    expect(result).toBeNull();
  });

  it("getActivityForUser returns null when activity belongs to another user", async () => {
    await env.db.execute(
      `insert into users (id, email, name, email_verified) values ('${OTHER_USER_ID}', 'other@athleteos.test', 'Other', true) on conflict (id) do nothing`,
    );
    const otherRows = await env.db
      .insert(activities)
      .values({
        userId: OTHER_USER_ID,
        source: "python-garminconnect",
        sourceActivityId: "g-99",
        type: "running",
        title: "Not yours",
        startedAt: new Date("2026-05-09T10:00:00Z"),
      })
      .returning({ id: activities.id });
    const otherId = otherRows[0]!.id;
    const result = await getActivityForUser(env.db, TEST_OWNER_USER_ID, otherId);
    expect(result).toBeNull();
  });
});
