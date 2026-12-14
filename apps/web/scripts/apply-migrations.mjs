// One-off: apply remaining drizzle migrations + record their hashes in
// __drizzle_migrations. Used because `drizzle-kit migrate` was silently
// exit-coding 1 on Neon under unclear conditions; this version prints the
// real per-statement failure if any.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import postgres from "postgres";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const drizzleDir = path.join(__dirname, "..", "drizzle");

const journal = JSON.parse(
  readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8"),
);

// Hashes lifted from local Docker which has all 7 applied cleanly.
const hashByTag = {
  "0000_garmin_ingest": "d3e030d9accfbb854f8338f5cfd75b6195b0c1db464ae48d0dc2cf5dbc710c2a",
  "0001_canonical_tables": "5f19b0f1e08fe639c516251802335b0afc0b6c7cde9de4d37ac01c00b948d5e8",
  "0002_athlete_profile": "e689b7271167b29286d08b551a991df025900a50e68d8c5fc695db01985f84f2",
  "0003_better_auth_tables": "54777e3a806cc6cee4b39176120d008cd4ac4c3dc5e02849a228f3daab62acb5",
  "0004_drop_redundant_profile_index": "f7666c1804100f83fb1ffacf4b3f62f2ca0ff4cbb2510e502fadbb6aca5e16a2",
  "0005_analytics_snapshots": "e123a211cd945a162fee3618e59f2687de7d55592b57b716026849ca7476c681",
  "0006_recommendations": "5d5646ac537c0aa7bbf1b4dc87f7513231057aacea9de7256cd97d1c6f1cb10b",
  "0007_careful_jackal": "34477e00b9f11fb1b334fc2dfd3f79fd48d29d3502784abc33c495bc86a12916",
};

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL not set");

const sql = postgres(url, { prepare: false, onnotice: () => {} });

try {
  const applied = await sql`select hash from drizzle.__drizzle_migrations`;
  const appliedSet = new Set(applied.map((r) => r.hash));

  for (const entry of journal.entries) {
    const tag = entry.tag;
    const hash = hashByTag[tag];
    if (!hash) throw new Error(`no hash recorded for ${tag}`);

    if (appliedSet.has(hash)) {
      console.log(`SKIP ${tag} (already recorded)`);
      continue;
    }

    const sqlPath = path.join(drizzleDir, `${tag}.sql`);
    const body = readFileSync(sqlPath, "utf8");
    const stmts = body
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);

    console.log(`APPLY ${tag} (${stmts.length} statements)`);
    for (const stmt of stmts) {
      try {
        await sql.unsafe(stmt);
      } catch (e) {
        // Ignore "already exists" so we can resume from a partially-applied state.
        if (
          /already exists/i.test(e.message) ||
          /duplicate/i.test(e.message) ||
          /does not exist/i.test(e.message)
        ) {
          console.log(`  WARN ${e.message.split("\n")[0]} — continuing`);
          continue;
        }
        console.error(`  FAIL: ${e.message}`);
        console.error(`  STMT: ${stmt.slice(0, 200)}`);
        throw e;
      }
    }

    await sql`insert into drizzle.__drizzle_migrations (hash, created_at) values (${hash}, ${entry.when})`;
    console.log(`  RECORDED ${tag}`);
  }

  console.log("DONE");
} finally {
  await sql.end();
}
