// Phase 6.0 — Window helpers for analytics. Build on the Phase-5 TZ
// primitives so analytics windows are athlete-local calendar days, never
// raw UTC durations. Per pre-Phase-6 design review item #4.

import { localMidnightDaysBefore, resolveToday } from "../dashboard/today";

export interface CalendarRange {
  /** Inclusive YYYY-MM-DD calendar date (athlete-local). */
  fromDate: string;
  /** Inclusive YYYY-MM-DD calendar date (athlete-local). */
  toDate: string;
}

function isoDateFromUtc(d: Date, tz: string): string {
  // Render the local Y/M/D for the provided UTC instant in the given tz.
  // For windows, we pass UTC instants computed by localMidnightDaysBefore so
  // the local calendar date is unambiguous.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Build a calendar-day window of length `windowDays` ending on `now`'s local
 * date (inclusive on both ends).
 *
 * @param now - reference UTC instant; the snapshot's "as-of" moment.
 * @param tz  - athlete TZ string (or null for UTC fallback).
 * @param windowDays - 7 / 14 / 28 / 90 etc. Length of the window in local days.
 */
export function buildWindow(
  now: Date,
  tz: string | null | undefined,
  windowDays: number,
): CalendarRange & { tz: string; toLocalDate: string } {
  const today = resolveToday(now, tz);
  // Start = local midnight of (today - (windowDays - 1)). Spans windowDays
  // calendar days inclusive of today, e.g. windowDays=28 → 28 days incl today.
  const startUtc = localMidnightDaysBefore(today, windowDays - 1);
  const fromDate = isoDateFromUtc(startUtc, today.tz);
  return {
    fromDate,
    toDate: today.localDate,
    tz: today.tz,
    toLocalDate: today.localDate,
  };
}
