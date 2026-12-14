// Server-side formatters. UI components receive display-ready strings;
// the canonical (database) shapes never leak into the client bundle.
// Phase 5 hard-codes metric units (km / kg / bpm) — see pre-Phase-5
// design review item #6. A `units` field can join `athlete_profiles` later
// when the rest of the settings story lands.

export function formatKm(meters: number | null | undefined, digits = 1): string {
  if (meters == null) return "—";
  return `${(meters / 1000).toFixed(digits)} km`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export function formatBpm(bpm: number | null | undefined): string {
  return bpm == null ? "—" : `${bpm} bpm`;
}

export function formatLocalDate(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toISOString().slice(0, 10);
}

export interface FreshnessLabel {
  text: string;
  /** True when the underlying data is older than the staleness threshold. */
  stale: boolean;
}

const STALE_THRESHOLD_DAYS = 2;

export function freshnessLabel(
  fetchedAt: Date | null | undefined,
  now: Date,
): FreshnessLabel | null {
  if (!fetchedAt) return null;
  const ageMs = now.getTime() - fetchedAt.getTime();
  const ageDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  if (ageDays <= 0) {
    const hours = Math.max(0, Math.floor(ageMs / (60 * 60 * 1000)));
    return { text: hours <= 1 ? "just now" : `${hours}h ago`, stale: false };
  }
  if (ageDays === 1) return { text: "1 day ago", stale: false };
  return { text: `${ageDays} days ago`, stale: ageDays > STALE_THRESHOLD_DAYS };
}
