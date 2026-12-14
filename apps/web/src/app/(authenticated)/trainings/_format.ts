// Pure formatters used by the trainings list + detail pages. Kept separate
// so they're unit-testable without rendering the React components.

const TYPE_LABELS: Record<string, string> = {
  running: "Run",
  cycling: "Ride",
  swimming: "Swim",
  treadmill_running: "Treadmill",
  indoor_cycling: "Indoor cycling",
  strength_training: "Strength",
  yoga: "Yoga",
  walking: "Walk",
  hiking: "Hike",
};

export function formatType(type: string): string {
  return TYPE_LABELS[type] ?? type.replace(/_/g, " ");
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "—";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return s > 0 && m < 5 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

export function formatDistanceKm(meters: number | null): string {
  if (meters == null || !Number.isFinite(meters)) return "—";
  return `${(meters / 1000).toFixed(2)} km`;
}

/** Formats sec/km as "M:SS /km". Returns "—" for null or non-finite. */
export function formatPace(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "—";
  const total = Math.round(secPerKm);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")} /km`;
}

export function formatHr(bpm: number | null): string {
  if (bpm == null || !Number.isFinite(bpm)) return "—";
  return `${Math.round(bpm)} bpm`;
}

export function formatNumber(v: number | null, suffix = ""): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${Math.round(v * 10) / 10}${suffix}`;
}

const DATE_FMT = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDateLong(d: Date): string {
  return DATE_FMT.format(d);
}

export function formatTime(d: Date): string {
  return TIME_FMT.format(d);
}
