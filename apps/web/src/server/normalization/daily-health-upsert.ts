import { sql } from "drizzle-orm";

import type { Db } from "../db/client";
import { GROUP_COLUMNS, type DailyHealthGroup } from "./groups";

export interface DailyHealthGroupValues {
  // Snake_case keys matching column names in GROUP_COLUMNS[group].
  // Missing keys → NULL.
  [columnName: string]: number | string | null | undefined;
}

export interface DailyHealthUpsertInput {
  userId: string;
  date: string; // YYYY-MM-DD
  group: DailyHealthGroup;
  snapshotId: string;
  fetchedAt: Date;
  values: DailyHealthGroupValues;
}

export interface DailyHealthUpsertResult {
  // True if the row was inserted or this group's columns were updated.
  // False if the conflict UPDATE was skipped because the snapshot was older
  // than the existing group provenance (freshness gate dropped the write).
  applied: boolean;
}

/**
 * Freshness-gated upsert into daily_health_summaries.
 *
 * Rule:
 *   - INSERT a new row if (user_id, date) does not exist; the row carries
 *     this group's owned column values plus this group's provenance
 *     (snapshot_id, fetched_at). All other groups' columns are NULL.
 *   - On conflict (user_id, date), UPDATE this group's owned columns and
 *     this group's provenance ONLY IF the incoming snapshot's fetched_at
 *     is >= the existing {group}_from_fetched_at (NULL existing → apply).
 *   - Other groups' columns and other groups' provenance are never touched.
 *
 * The `>=` (not `>`) keeps replays of the same snapshot idempotent: identical
 * fetched_at → applies → same values written. Strictly older snapshots are
 * dropped via the WHERE on the conflict UPDATE; the row is unchanged.
 */
export async function upsertDailyHealthGroup(
  db: Db,
  input: DailyHealthUpsertInput,
): Promise<DailyHealthUpsertResult> {
  const { userId, date, group, snapshotId, fetchedAt, values } = input;
  const groupCols = GROUP_COLUMNS[group];
  const fromIdCol = `${group}_from_snapshot_id`;
  const fromFetchedAtCol = `${group}_from_fetched_at`;

  const allCols = [
    "user_id",
    "date",
    fromIdCol,
    fromFetchedAtCol,
    ...groupCols,
  ];
  // postgres-js with prepare:false can't bind native Date objects — it falls
  // back to unprepared protocol and tries to JSON.stringify the value as a
  // string. Convert Date → ISO string; Postgres parses it as timestamptz.
  const fetchedAtSerialized =
    fetchedAt instanceof Date ? fetchedAt.toISOString() : fetchedAt;
  const allValues: unknown[] = [
    userId,
    date,
    snapshotId,
    fetchedAtSerialized,
    ...groupCols.map((c) => values[c] ?? null),
  ];

  const colsSql = sql.join(
    allCols.map((c) => sql.identifier(c)),
    sql`, `,
  );
  const valsSql = sql.join(
    allValues.map((v) => sql`${v}`),
    sql`, `,
  );

  const setParts = [
    ...groupCols.map(
      (c) => sql`${sql.identifier(c)} = EXCLUDED.${sql.identifier(c)}`,
    ),
    sql`${sql.identifier(fromIdCol)} = EXCLUDED.${sql.identifier(fromIdCol)}`,
    sql`${sql.identifier(fromFetchedAtCol)} = EXCLUDED.${sql.identifier(
      fromFetchedAtCol,
    )}`,
    sql`updated_at = now()`,
    sql`last_normalized_at = now()`,
  ];
  const setSql = sql.join(setParts, sql`, `);

  // Freshness gate (per post-implementation review):
  //   - first write into the group always applies (existing fetched_at NULL)
  //   - strictly newer snapshot always overwrites
  //   - identical fetched_at applies ONLY when the snapshot id matches
  //     (idempotent replay of THIS snapshot). Two distinct snapshots that
  //     happen to share the run-level fetched_at do NOT race-overwrite each
  //     other.
  const stmt = sql`
    INSERT INTO daily_health_summaries (${colsSql})
    VALUES (${valsSql})
    ON CONFLICT (user_id, date) DO UPDATE SET ${setSql}
    WHERE
      daily_health_summaries.${sql.identifier(fromFetchedAtCol)} IS NULL
      OR EXCLUDED.${sql.identifier(fromFetchedAtCol)} > daily_health_summaries.${sql.identifier(fromFetchedAtCol)}
      OR (
        EXCLUDED.${sql.identifier(fromFetchedAtCol)} = daily_health_summaries.${sql.identifier(fromFetchedAtCol)}
        AND EXCLUDED.${sql.identifier(fromIdCol)} IS NOT DISTINCT FROM daily_health_summaries.${sql.identifier(fromIdCol)}
      )
    RETURNING id
  `;

  const result = (await db.execute(stmt)) as unknown as Array<{ id: string }>;
  return { applied: result.length > 0 };
}
