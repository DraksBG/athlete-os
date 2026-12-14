import { createHash, timingSafeEqual } from "node:crypto";

import {
  INGEST_SCHEMA_VERSION,
  ingestPayloadSchema,
} from "@athleteos/schemas/ingest";
import { and, eq, inArray } from "drizzle-orm";

import { db as defaultDb, type Db } from "@/server/db/client";
import {
  athleteProfiles,
  garminRawSnapshots,
  garminSyncRuns,
  recommendations,
} from "@/server/db/schema";
import { recomputeRange } from "@/server/analytics/snapshot";
import { resolveToday } from "@/server/dashboard/today";
import { normalizeSnapshots } from "@/server/normalization";
import type { NormalizationOutcome } from "@/server/normalization";

export const MAX_INGEST_BYTES = 3.5 * 1024 * 1024;

const HEADER_IDEMPOTENCY = "x-athleteos-idempotency-key";
const HEADER_AUTH = "authorization";
const HEADER_CONTENT_LENGTH = "content-length";

export interface IngestEnv {
  ingestKey: string;
  ownerUserId: string;
}

export function readEnv(): IngestEnv {
  const ingestKey = process.env.ATHLETEOS_INGEST_KEY;
  const ownerUserId = process.env.ATHLETEOS_OWNER_USER_ID;
  if (!ingestKey || !ownerUserId) {
    throw new Error(
      "ATHLETEOS_INGEST_KEY and ATHLETEOS_OWNER_USER_ID must be set",
    );
  }
  return { ingestKey, ownerUserId };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "utf8");
  const bBuf = Buffer.from(b, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

function verifyBearer(headerValue: string | null, expected: string): boolean {
  if (!headerValue) return false;
  const prefix = "Bearer ";
  if (!headerValue.startsWith(prefix)) return false;
  return timingSafeStringEqual(headerValue.slice(prefix.length), expected);
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export interface IngestDeps {
  db?: Db;
  env?: IngestEnv;
  // When true, post-commit normalization is awaited before responding.
  // Defaults to true so tests get deterministic state. Production callers
  // can set this to false if normalization should be deferred to a worker
  // (we'll flip this in Phase 5+ when Inngest lands).
  awaitNormalize?: boolean;
}

interface TxnResult {
  response: Response;
  insertedSnapshotIds: string[];
}

export async function handleIngest(request: Request, deps: IngestDeps = {}): Promise<Response> {
  const env = deps.env ?? readEnv();
  const database = deps.db ?? defaultDb;

  if (!verifyBearer(request.headers.get(HEADER_AUTH), env.ingestKey)) {
    return jsonResponse(401, { error: "Unauthorized" });
  }

  const idempotencyKey = request.headers.get(HEADER_IDEMPOTENCY);
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 200) {
    return jsonResponse(400, {
      error: "Missing or invalid X-AthleteOS-Idempotency-Key header",
    });
  }

  const declaredLength = Number(request.headers.get(HEADER_CONTENT_LENGTH) ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_INGEST_BYTES) {
    return jsonResponse(413, {
      error: `Body exceeds ${MAX_INGEST_BYTES} bytes; chunk by date`,
    });
  }

  const bodyText = await request.text();
  if (bodyText.length > MAX_INGEST_BYTES) {
    return jsonResponse(413, {
      error: `Body exceeds ${MAX_INGEST_BYTES} bytes; chunk by date`,
    });
  }
  const requestHash = sha256Hex(bodyText);

  let raw: unknown;
  try {
    raw = JSON.parse(bodyText);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON" });
  }

  if (!isPlainObject(raw) || raw.schemaVersion !== INGEST_SCHEMA_VERSION) {
    return jsonResponse(412, {
      error: `Expected schemaVersion=${INGEST_SCHEMA_VERSION}`,
      received: isPlainObject(raw) ? raw.schemaVersion : null,
    });
  }

  const parsed = ingestPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonResponse(400, {
      error: "Payload failed validation",
      issues: parsed.error.issues,
    });
  }
  const payload = parsed.data;

  const txnResult: TxnResult = await database.transaction(async (tx) => {
    const existing = await tx
      .select({
        id: garminSyncRuns.id,
        requestHash: garminSyncRuns.requestHash,
        itemCounts: garminSyncRuns.itemCounts,
      })
      .from(garminSyncRuns)
      .where(eq(garminSyncRuns.idempotencyKey, idempotencyKey))
      .limit(1);

    const prior = existing[0];
    if (prior) {
      if (prior.requestHash !== requestHash) {
        return {
          response: jsonResponse(409, {
            error: "Idempotency-Key reused with a different request body",
            syncRunId: prior.id,
          }),
          insertedSnapshotIds: [],
        };
      }
      const priorCounts = (prior.itemCounts ?? {}) as Record<string, number>;
      const accepted = Object.values(priorCounts).reduce((a, b) => a + b, 0);
      return {
        response: jsonResponse(200, {
          status: "duplicate",
          syncRunId: prior.id,
          acceptedSnapshots: accepted,
          duplicateSnapshots: payload.snapshots.length,
          rejectedSnapshots: 0,
          warnings: ["Idempotent replay; no new rows written"],
        }),
        insertedSnapshotIds: [],
      };
    }

    const itemCounts: Record<string, number> = {};
    for (const s of payload.snapshots) {
      itemCounts[s.dataType] = (itemCounts[s.dataType] ?? 0) + 1;
    }

    const insertedRuns = await tx
      .insert(garminSyncRuns)
      .values({
        userId: env.ownerUserId,
        source: payload.source,
        syncType: payload.syncType,
        dateFrom: payload.dateFrom,
        dateTo: payload.dateTo,
        status: "pending",
        idempotencyKey,
        requestHash,
        schemaVersion: payload.schemaVersion,
        itemCounts,
      })
      .returning({ id: garminSyncRuns.id });
    const run = insertedRuns[0];
    if (!run) throw new Error("Failed to insert garmin_sync_runs row");

    const inserted = await tx
      .insert(garminRawSnapshots)
      .values(
        payload.snapshots.map((s) => ({
          userId: env.ownerUserId,
          syncRunId: run.id,
          source: payload.source,
          dataType: s.dataType,
          snapshotDate: s.snapshotDate,
          externalId: s.externalId,
          payload: s.payload,
          payloadHash: s.payloadHash,
          rawSizeBytes: s.rawSizeBytes,
          fetchedAt: new Date(payload.fetchedAt),
          schemaVersion: payload.schemaVersion,
        })),
      )
      .onConflictDoNothing({
        target: [
          garminRawSnapshots.userId,
          garminRawSnapshots.source,
          garminRawSnapshots.dataType,
          garminRawSnapshots.snapshotDate,
          garminRawSnapshots.externalId,
          garminRawSnapshots.payloadHash,
        ],
      })
      .returning({ id: garminRawSnapshots.id });

    const accepted = inserted.length;
    const duplicate = payload.snapshots.length - accepted;

    await tx
      .update(garminSyncRuns)
      .set({
        status: duplicate > 0 && accepted === 0 ? "partial" : "success",
        completedAt: new Date(),
      })
      .where(eq(garminSyncRuns.id, run.id));

    return {
      response: jsonResponse(200, {
        status: "accepted",
        syncRunId: run.id,
        acceptedSnapshots: accepted,
        duplicateSnapshots: duplicate,
        rejectedSnapshots: 0,
        warnings: [],
      }),
      insertedSnapshotIds: inserted.map((r) => r.id),
    };
  });

  // Post-commit: normalize the freshly-inserted snapshots into canonical
  // tables, then recompute analytics snapshots for the affected dates. Both
  // are best-effort — failures MUST NOT roll back the raw insert. Per
  // pre-Phase-6.2 design review #1: recompute MUST chain after
  // normalization, not race it (recompute reads canonical rows that
  // normalization just wrote).
  const awaitPostCommit = deps.awaitNormalize ?? true;
  if (txnResult.insertedSnapshotIds.length > 0) {
    const snapshotDates = unique(payload.snapshots.map((s) => s.snapshotDate));
    const promise = runPostCommitSafely(
      database,
      env.ownerUserId,
      txnResult.insertedSnapshotIds,
      snapshotDates,
    );
    if (awaitPostCommit) {
      await promise;
    } else {
      promise.catch(() => {
        /* runPostCommitSafely never rejects; this is belt-and-braces. */
      });
    }
  }

  return txnResult.response;
}

/**
 * Single safe wrapper for the post-commit chain. Per post-Phase-6.2
 * MUST-FIX: even though `runNormalizationSafely` and `runRecomputeSafely`
 * each wrap their own try/catch, an outer `.then()` chain could leak if those
 * inner wrappers ever regress. This top-level catch defends the request
 * handler unconditionally.
 */
async function runPostCommitSafely(
  db: Db,
  userId: string,
  snapshotIds: readonly string[],
  snapshotDates: readonly string[],
): Promise<void> {
  try {
    await runNormalizationSafely(db, snapshotIds);
    await runRecomputeSafely(db, userId, snapshotDates);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[post-commit] unexpected rejection escaped inner wrappers", {
      userId,
      snapshotCount: snapshotIds.length,
      err,
    });
  }
}

function unique<T>(xs: readonly T[]): T[] {
  return Array.from(new Set(xs));
}

/**
 * Look up the athlete's IANA timezone string. Returns `null` if the user
 * has no profile or the column is null/empty. Never throws.
 */
async function loadAthleteTimezone(db: Db, userId: string): Promise<string | null> {
  try {
    const rows = await db
      .select({ timezone: athleteProfiles.timezone })
      .from(athleteProfiles)
      .where(eq(athleteProfiles.userId, userId))
      .limit(1);
    const tz = rows[0]?.timezone;
    return tz && tz.trim() !== "" ? tz.trim() : null;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[recompute] failed to read athlete timezone", { userId, err });
    return null;
  }
}

/**
 * Recompute analytics snapshots for the dates touched by an ingest, plus
 * athlete-local today. Per pre-Phase-6.2 design review:
 *   - tz read failure → UTC fallback (don't block ingest)
 *   - invalid tz → UTC fallback + log (resolveToday throws on invalid)
 *   - any throw inside recomputeRange → swallowed + structured log
 */
async function runRecomputeSafely(
  db: Db,
  userId: string,
  ingestSnapshotDates: readonly string[],
): Promise<void> {
  const dbTz = await loadAthleteTimezone(db, userId);
  let resolvedTz: string | null = dbTz;
  let todayLocal: string;
  try {
    todayLocal = resolveToday(new Date(), resolvedTz).localDate;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[recompute] invalid tz; falling back to UTC", {
      userId,
      tz: resolvedTz,
      err,
    });
    resolvedTz = null;
    todayLocal = resolveToday(new Date(), null).localDate;
  }
  const dates = unique([...ingestSnapshotDates, todayLocal]).sort();

  // Per final whole-app review MUST-FIX #1 (re-validation): recompute
  // analytics FIRST, then delete recommendations only on successful
  // recompute. Delete-first races with concurrent dashboard reads — they
  // would regenerate a recommendation from stale analytics, then
  // `recomputeRange` finishes and leaves the regenerated stale rec in
  // place. Recompute-first means a brief window where the old rec is
  // shown (with stale chip), but no durable stale rec is regenerated.
  // If recompute fails, we keep the old recommendation rather than burn it.
  try {
    await recomputeRange(db, userId, resolvedTz, dates);
    try {
      await db
        .delete(recommendations)
        .where(
          and(
            eq(recommendations.userId, userId),
            inArray(recommendations.targetDate, dates),
          ),
        );
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[recompute] recommendation invalidation failed", {
        userId,
        dates,
        err,
      });
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[recompute] recomputeRange threw; ingest unaffected", {
      userId,
      tz: resolvedTz,
      dates,
      snapshotCount: ingestSnapshotDates.length,
      err,
    });
  }
}

async function runNormalizationSafely(
  db: Db,
  ids: readonly string[],
): Promise<NormalizationOutcome[]> {
  try {
    const outcomes = await normalizeSnapshots(db, ids);
    for (const o of outcomes) {
      if (o.status === "error") {
        // Structured log so production observability (Sentry / OTel) picks it
        // up. We never throw — raw is durable and the user has a working
        // ingest contract regardless.
        // eslint-disable-next-line no-console
        console.error("[normalize] snapshot failed", {
          snapshotId: o.snapshotId,
          dataType: o.dataType,
          error: o.error,
        });
      }
    }
    return outcomes;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[normalize] orchestrator threw", err);
    return [];
  }
}
