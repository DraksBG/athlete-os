/**
 * @athleteos/schemas — shared Zod schemas across web + worker validation surfaces.
 *
 * Phase 0 ships only the entrypoint + namespace stubs so consumers can import
 * stable paths today. Real schemas land alongside their phase:
 *   - garmin/         → Phase 2 (ingest payloads)
 *   - canonical/      → Phase 3 (normalized tables) and Phase 6 (analytics)
 *   - recommendations/ → Phase 7 + Phase 8 (deterministic + AI structured output)
 */

export const placeholder = "athleteos" as const;

export * as garmin from "./garmin/index.js";
export * as ingest from "./ingest/index.js";
export * as canonical from "./canonical/index.js";
export * as recommendations from "./recommendations/index.js";
export * as profile from "./profile/index.js";
