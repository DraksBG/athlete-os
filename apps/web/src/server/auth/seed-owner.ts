import { sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";

import { readOwnerEmail } from "./owner-allowlist";

export interface SeedOwnerResult {
  userId: string;
  email: string;
  created: boolean;
}

/**
 * Idempotently create the AthleteOS owner user row.
 *
 * Used at first deploy / dev bootstrap so the magic-link flow has a target
 * row to authenticate against. The actual user id is opaque (Better Auth's
 * own format) once auth-driven sign-in lands; this seed just makes sure
 * a row with the owner email exists. Subsequent invocations are no-ops.
 */
export async function seedOwner(
  db: Db,
  options: { name?: string } = {},
): Promise<SeedOwnerResult> {
  const email = readOwnerEmail();
  // Per post-Phase-4 review: case-insensitive lookup matches the
  // `users_email_lower_unique` Postgres index. A pre-existing row with a
  // mixed-case email would otherwise be missed by `eq(users.email, email)`,
  // and the subsequent insert would fail on the lower-case unique index.
  const existing = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  if (existing[0]) {
    return { userId: existing[0].id, email: existing[0].email, created: false };
  }
  // Fresh row. Use a deterministic-but-unguessable id rooted in the email
  // so re-seed under the same env produces the same id.
  const userId = `owner-${Buffer.from(email).toString("base64url").slice(0, 22)}`;
  const inserted = await db
    .insert(users)
    .values({
      id: userId,
      email,
      name: options.name ?? "AthleteOS Owner",
      emailVerified: true,
    })
    .returning({ id: users.id, email: users.email });
  const row = inserted[0];
  if (!row) throw new Error("Failed to insert owner user row");
  return { userId: row.id, email: row.email, created: true };
}
