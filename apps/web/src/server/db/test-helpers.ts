import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";
import { users } from "./schema";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgres://athleteos:athleteos@localhost:5432/athleteos";

export const TEST_OWNER_USER_ID = "test-owner-user";
export const TEST_OWNER_EMAIL = "owner@athleteos.test";

export async function createTestDb() {
  const client = postgres(TEST_DATABASE_URL, { max: 4, prepare: false });
  const db = drizzle(client, { schema });
  await db.execute(
    `TRUNCATE TABLE "recommendations", "analytics_snapshots", "activity_samples", "activity_laps", "activities", "body_metrics", "daily_health_summaries", "daily_checkins", "athlete_profiles", "verifications", "accounts", "sessions", "garmin_raw_snapshots", "garmin_sync_runs", "users" RESTART IDENTITY CASCADE`,
  );
  await db
    .insert(users)
    .values({
      id: TEST_OWNER_USER_ID,
      email: TEST_OWNER_EMAIL,
      name: "Test Owner",
      emailVerified: true,
    })
    .onConflictDoNothing({ target: users.id });
  return {
    db,
    cleanup: async () => {
      await client.end({ timeout: 1 });
    },
  };
}

export async function isPostgresReachable(): Promise<boolean> {
  const client = postgres(TEST_DATABASE_URL, {
    max: 1,
    prepare: false,
    connect_timeout: 2,
  });
  try {
    await client`SELECT 1`;
    await client.end({ timeout: 1 });
    return true;
  } catch {
    try {
      await client.end({ timeout: 1 });
    } catch {
      /* ignore */
    }
    return false;
  }
}
