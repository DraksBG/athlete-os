import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { seedOwner } from "@/server/auth/seed-owner";
import * as schema from "@/server/db/schema";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema });

  try {
    const result = await seedOwner(db);
    process.stdout.write(JSON.stringify(result) + "\n");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
