// Pure timezone helpers for the Today dashboard.
//
// Why "today" needs to be local: a sync that lands at 23:30 in Sofia is
// "today's" sleep block — the server's UTC date would put it on tomorrow
// for an athlete in Asia. Per pre-Phase-5 design review item #1, the
// 7-day activity window must use [localToday-6 @ 00:00, localTomorrow @ 00:00)
// in athlete TZ, not server UTC. Athlete TZ comes from `athlete_profiles.timezone`.
//
// Returned bounds are HALF-OPEN: `startOfTodayUtc` is inclusive,
// `endOfTodayUtc` is exclusive (use `lt`, not `lte`, in queries).

const VALID_TZ_CACHE = new Map<string, boolean>();

function isValidTimeZone(tz: string): boolean {
  const cached = VALID_TZ_CACHE.get(tz);
  if (cached !== undefined) return cached;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    VALID_TZ_CACHE.set(tz, true);
    return true;
  } catch {
    VALID_TZ_CACHE.set(tz, false);
    return false;
  }
}

function localPartsAt(atUtc: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(atUtc);
  const m: Record<string, string> = {};
  for (const p of parts) m[p.type] = p.value;
  // Intl returns "24" for midnight in some locale/tz combinations; normalize.
  const hour = m.hour === "24" ? 0 : Number(m.hour);
  return {
    year: Number(m.year),
    month: Number(m.month),
    day: Number(m.day),
    hour,
    minute: Number(m.minute),
    second: Number(m.second),
  };
}

function utcOffsetMinutes(tz: string, atUtc: Date): number {
  const p = localPartsAt(atUtc, tz);
  const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((localAsUtcMs - atUtc.getTime()) / 60_000);
}

export function utcInstantForLocalMidnight(year: number, month: number, day: number, tz: string): Date {
  // Find the UTC instant whose local time in `tz` is exactly midnight on
  // (year, month, day). DST transitions cause the offset to differ between
  // a noon-guess and an actual-midnight guess, so iterate to convergence.
  // For unambiguous local midnights this loop converges on iteration 2.
  const targetLocalAsUtc = Date.UTC(year, month - 1, day);
  let guess = new Date(targetLocalAsUtc);
  for (let i = 0; i < 4; i++) {
    const offsetMin = utcOffsetMinutes(tz, guess);
    const next = new Date(targetLocalAsUtc - offsetMin * 60_000);
    if (next.getTime() === guess.getTime()) return next;
    guess = next;
  }
  return guess;
}

export interface ResolvedToday {
  /** Athlete-local calendar date in YYYY-MM-DD form. */
  localDate: string;
  /** Resolved IANA TZ. "UTC" if input was null/empty. */
  tz: string;
  /** Inclusive lower bound — first instant of the local day, expressed as UTC. */
  startOfTodayUtc: Date;
  /** EXCLUSIVE upper bound — first instant of the next local day, expressed as UTC. */
  endOfTodayUtc: Date;
}

/**
 * Resolve "today" in the athlete's local TZ.
 *
 * @param now - current UTC instant (RSC pages should pass `new Date()`; tests pass a fixed Date).
 * @param tz - IANA tz string from `athlete_profiles.timezone`, or null for UTC fallback.
 * @throws if `tz` is a non-empty string that Intl.DateTimeFormat rejects.
 */
export function resolveToday(now: Date, tz: string | null | undefined): ResolvedToday {
  const resolvedTz = tz && tz.trim() !== "" ? tz.trim() : "UTC";
  if (!isValidTimeZone(resolvedTz)) {
    throw new Error(`Invalid timezone: "${resolvedTz}"`);
  }
  const local = localPartsAt(now, resolvedTz);
  const localDate = `${String(local.year).padStart(4, "0")}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
  const startOfTodayUtc = utcInstantForLocalMidnight(local.year, local.month, local.day, resolvedTz);
  // End-of-day = start of next local day. Date.UTC handles month/year rollover
  // when day+1 overflows, and the iterative midnight resolver handles DST.
  const endOfTodayUtc = utcInstantForLocalMidnight(
    local.year,
    local.month,
    local.day + 1,
    resolvedTz,
  );
  return { localDate, tz: resolvedTz, startOfTodayUtc, endOfTodayUtc };
}

/**
 * UTC instant for local midnight `days` calendar days before `today`.
 *
 * Per post-Phase-5 design review item #1: we MUST NOT subtract
 * `days * 24h` from `startOfTodayUtc`. That misses the DST transition
 * inside the window — a 7-day window ending on a fall-back day would
 * be 24*7=168h, but actually spans 169 wall-clock hours (or 167 across
 * spring-forward), causing one hour of activities to be wrongly
 * included or excluded at the boundary.
 *
 * We instead resolve local midnight on the calendar date `(today.day - days)`,
 * with month/year rollover handled by `Date.UTC`.
 */
export function localMidnightDaysBefore(today: ResolvedToday, days: number): Date {
  const [yStr, mStr, dStr] = today.localDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  return utcInstantForLocalMidnight(y, m, d - days, today.tz);
}
