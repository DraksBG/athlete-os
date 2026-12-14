// Phase 5 dashboard cards. Six metric renderers + one shared Card primitive
// in a single file per pre-Phase-5 design review item ("avoid one file per tiny
// card"). Components receive display-ready strings — no DB shapes leak here.
//
// Phase 6.3 — HrvCard / RhrCard / SleepCard read from analytics_snapshots
// (`recoveryAnalytics`) instead of `daily_health_summaries` directly. They
// render Phase 6's signature copy: deviation vs. 28-day baseline + a
// low-confidence chip when nObservations is too thin and a stale chip when
// today's snapshot hasn't recomputed yet.

import type { ReactNode } from "react";

import type {
  ActivitySummary,
  SyncSummary,
  WeekVolume,
} from "@/server/dashboard/reader";
import type {
  RecoveryMetricView,
  SleepRecoveryView,
} from "@/server/dashboard/recovery-analytics";

import {
  formatBpm,
  formatDuration,
  formatKm,
  formatLocalDate,
  freshnessLabel,
} from "./format";

interface CardProps {
  title: string;
  asOf?: { fetchedAt: Date | null | undefined; now: Date };
  children: ReactNode;
}

export function Card({ title, asOf, children }: CardProps) {
  const fresh = asOf ? freshnessLabel(asOf.fetchedAt, asOf.now) : null;
  return (
    <section className="rounded-card border border-border bg-background-surface p-5 shadow-[inset_0_1px_0_0_hsl(var(--border-subtle))]">
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-foreground-secondary">
          {title}
        </h2>
        {fresh ? (
          <span
            className={`rounded-[--radius-pill] border px-2 py-0.5 text-[10px] uppercase tracking-wide ${
              fresh.stale
                ? "border-status-risk/40 bg-status-risk/10 text-status-risk"
                : "border-border bg-background-elevated text-foreground-muted"
            }`}
          >
            {fresh.text}
          </span>
        ) : null}
      </header>
      {children}
    </section>
  );
}

export function EmptyBody({ message }: { message: string }) {
  return <p className="text-sm text-foreground-muted">{message}</p>;
}

const RUN_HINT = "No data yet — run a Garmin sync to populate this view.";

export function ActivityCard({
  data,
  now,
}: {
  data: ActivitySummary | null;
  now: Date;
}) {
  if (!data) {
    return (
      <Card title="Latest activity">
        <EmptyBody message={RUN_HINT} />
      </Card>
    );
  }
  return (
    <Card title="Latest activity" asOf={{ fetchedAt: data.startedAt, now }}>
      <p className="text-2xl font-semibold text-foreground">
        {data.title?.trim() || prettyType(data.type)}
      </p>
      <p className="mt-1 text-sm text-foreground-secondary">
        {prettyType(data.type)} · {formatLocalDate(data.startedAt)}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <Stat label="Distance" value={formatKm(data.distanceMeters)} />
        <Stat label="Duration" value={formatDuration(data.durationSeconds)} />
        <Stat label="Avg HR" value={formatBpm(data.avgHr)} />
      </dl>
    </Card>
  );
}

export function VolumeCard({ data }: { data: WeekVolume }) {
  if (data.count === 0) {
    return (
      <Card title="7-day volume">
        <EmptyBody message="No activities in the last 7 days." />
      </Card>
    );
  }
  return (
    <Card title="7-day volume">
      <p className="text-2xl font-semibold text-foreground">
        {formatKm(data.totalDistanceMeters)}
      </p>
      <p className="mt-1 text-sm text-foreground-secondary">
        {data.count} {data.count === 1 ? "activity" : "activities"} ·{" "}
        {formatDuration(data.totalDurationSeconds)} total
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <Stat
          label="Running"
          value={`${formatKm(data.runningDistanceMeters)}`}
          hint={`${data.runningCount} run${data.runningCount === 1 ? "" : "s"}`}
        />
        <Stat
          label="Run duration"
          value={formatDuration(data.runningDurationSeconds)}
        />
      </dl>
    </Card>
  );
}

export function SleepCard({
  data,
  forDate,
  isStale,
}: {
  data: SleepRecoveryView | null;
  forDate: string | null;
  isStale: boolean;
}) {
  if (!data || forDate === null) {
    return (
      <Card title="Sleep">
        <EmptyBody message={RUN_HINT} />
      </Card>
    );
  }
  const headline = sleepHeadline(data.debtMinutes7d);
  const subline = sleepSubline(data, forDate, isStale);
  return (
    <Card title="Sleep">
      <p className="text-2xl font-semibold text-foreground">{headline}</p>
      <p className="mt-1 text-sm text-foreground-secondary">{subline}</p>
      {(data.lowConfidence || isStale) ? (
        <p className="mt-3">
          {isStale ? <StaleChip date={forDate} /> : null}
          {data.lowConfidence ? (
            <LowConfidenceChip n={data.recentNObservations} unit="recent days" />
          ) : null}
        </p>
      ) : null}
    </Card>
  );
}

export function HrvCard({
  data,
  forDate,
  isStale,
}: {
  data: RecoveryMetricView | null;
  forDate: string | null;
  isStale: boolean;
}) {
  if (!data || forDate === null) {
    return (
      <Card title="HRV (overnight)">
        <EmptyBody message={RUN_HINT} />
      </Card>
    );
  }
  if (data.missingToday) {
    return (
      <Card title="HRV (overnight)">
        <p className="text-2xl font-semibold text-foreground">No data for today</p>
        <p className="mt-1 text-sm text-foreground-secondary">
          Baseline: {formatMs(data.baselineValue)} (28-day median){" "}
          {isStale ? <span>· as of {forDate}</span> : null}
        </p>
        {data.lowConfidence ? (
          <p className="mt-3"><LowConfidenceChip n={data.nObservations} unit="days" /></p>
        ) : null}
      </Card>
    );
  }
  return (
    <Card title="HRV (overnight)">
      <p className="text-2xl font-semibold text-foreground">{hrvHeadline(data)}</p>
      <p className="mt-1 text-sm text-foreground-secondary">
        today: {formatMs(data.todayValue)} · baseline: {formatMs(data.baselineValue)} (28d median)
      </p>
      {(data.lowConfidence || isStale) ? (
        <p className="mt-3">
          {isStale ? <StaleChip date={forDate} /> : null}
          {data.lowConfidence ? (
            <LowConfidenceChip n={data.nObservations} unit="days" />
          ) : null}
        </p>
      ) : null}
    </Card>
  );
}

export function RhrCard({
  data,
  forDate,
  isStale,
}: {
  data: RecoveryMetricView | null;
  forDate: string | null;
  isStale: boolean;
}) {
  if (!data || forDate === null) {
    return (
      <Card title="Resting HR">
        <EmptyBody message={RUN_HINT} />
      </Card>
    );
  }
  if (data.missingToday) {
    return (
      <Card title="Resting HR">
        <p className="text-2xl font-semibold text-foreground">No data for today</p>
        <p className="mt-1 text-sm text-foreground-secondary">
          Baseline: {formatBpm(data.baselineValue)} (28-day median){" "}
          {isStale ? <span>· as of {forDate}</span> : null}
        </p>
        {data.lowConfidence ? (
          <p className="mt-3"><LowConfidenceChip n={data.nObservations} unit="days" /></p>
        ) : null}
      </Card>
    );
  }
  return (
    <Card title="Resting HR">
      <p className="text-2xl font-semibold text-foreground">{rhrHeadline(data)}</p>
      <p className="mt-1 text-sm text-foreground-secondary">
        today: {formatBpm(data.todayValue)} · baseline: {formatBpm(data.baselineValue)} (28d median)
      </p>
      {(data.lowConfidence || isStale) ? (
        <p className="mt-3">
          {isStale ? <StaleChip date={forDate} /> : null}
          {data.lowConfidence ? (
            <LowConfidenceChip n={data.nObservations} unit="days" />
          ) : null}
        </p>
      ) : null}
    </Card>
  );
}

function formatMs(v: number | null): string {
  return v == null ? "—" : `${Math.round(v)} ms`;
}

function StaleChip({ date }: { date: string }) {
  return (
    <span className="mr-2 rounded-[--radius-pill] border border-border bg-background-elevated px-2 py-0.5 text-[10px] uppercase tracking-wide text-foreground-muted">
      As of {date}
    </span>
  );
}

function LowConfidenceChip({ n, unit }: { n: number; unit: string }) {
  return (
    <span className="rounded-[--radius-pill] border border-status-risk/40 bg-status-risk/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-status-risk">
      Low confidence — {n} {unit}
    </span>
  );
}

/** Symmetric round-half-away-from-zero. Per re-validation pass: plain
 *  `Math.round(-0.5) === -0` while `Math.round(+0.5) === 1`. Asymmetric
 *  rounding makes a -0.5% delta render "at baseline" but +0.5% render
 *  "1% above" — small but real UX inconsistency.
 */
function roundSymmetric(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

export function hrvHeadline(d: RecoveryMetricView): string {
  // Per pre-Phase-6.3 design review #3: HRV headline uses percent.
  // Per post-Phase-6.3 SHOULD-FIX #1: round FIRST, then compare to 0.
  if (d.todayValue === null || d.deltaPercent === null) return `${formatMs(d.todayValue)}`;
  const roundedPct = roundSymmetric(d.deltaPercent);
  if (roundedPct === 0) return `HRV at baseline (${formatMs(d.todayValue)})`;
  const dir = roundedPct < 0 ? "below" : "above";
  return `HRV is ${Math.abs(roundedPct)}% ${dir} baseline`;
}

export function rhrHeadline(d: RecoveryMetricView): string {
  if (d.todayValue === null || d.deltaAbsolute === null) return `${formatBpm(d.todayValue)}`;
  const roundedBpm = roundSymmetric(d.deltaAbsolute);
  if (roundedBpm === 0) return `RHR at baseline (${formatBpm(d.todayValue)})`;
  const dir = roundedBpm > 0 ? "above" : "below";
  return `RHR is ${Math.abs(roundedBpm)} bpm ${dir} baseline`;
}

export function sleepHeadline(debtMinutes: number | null): string {
  if (debtMinutes === null) return "Sleep — no baseline yet";
  // Defensive rounding (post-Phase-6.3 NIT) — guarantees integer copy even if
  // upstream ever passes a fractional value.
  const m = Math.round(debtMinutes);
  if (m === 0) return "Sleep on baseline";
  if (m > 0) return `Sleep deficit: ${m} min`;
  return `Sleep surplus: ${Math.abs(m)} min`;
}

function sleepSubline(data: SleepRecoveryView, forDate: string, isStale: boolean): string {
  const today = data.todayMinutes != null ? `${Math.round(data.todayMinutes / 60 * 10) / 10}h` : "—";
  const base = data.baselineMinutes != null
    ? `${Math.round(data.baselineMinutes / 60 * 10) / 10}h`
    : "—";
  const stalePart = isStale ? ` · as of ${forDate}` : "";
  return `today: ${today} · baseline: ${base}${stalePart}`;
}

export function SyncCard({ data, now }: { data: SyncSummary | null; now: Date }) {
  if (!data) {
    return (
      <Card title="Sync status">
        <EmptyBody message="No syncs recorded yet." />
      </Card>
    );
  }
  const finishedAt = data.completedAt ?? data.startedAt;
  const tone = syncTone(data.status, data.errorCount);
  // Per post-Phase-5 design review item #2: "pending" must NOT render in
  // the success tone. It is in-flight / unknown — render neutral instead.
  const headlineClass =
    tone === "warn"
      ? "text-status-risk"
      : tone === "info"
        ? "text-foreground-secondary"
        : "text-foreground";
  const headlineText = data.status === "pending" ? "In progress" : prettyStatus(data.status);
  return (
    <Card title="Sync status" asOf={{ fetchedAt: finishedAt, now }}>
      <p className={`text-2xl font-semibold ${headlineClass}`}>{headlineText}</p>
      <p className="mt-1 text-sm text-foreground-secondary">
        {data.source} · {formatLocalDate(data.startedAt)}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <Stat label="Items" value={String(data.itemCountTotal)} />
        <Stat
          label="Errors"
          value={String(data.errorCount)}
          hint={data.errorCount > 0 ? "see logs" : undefined}
        />
        <Stat label="Warnings" value={String(data.warningCount)} />
      </dl>
    </Card>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
}) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-foreground-muted">
        {label}
      </dt>
      <dd className="mt-1 text-base font-medium text-foreground">{value}</dd>
      {hint ? (
        <span className="text-[11px] text-foreground-muted">{hint}</span>
      ) : null}
    </div>
  );
}

function prettyType(type: string): string {
  return type.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function prettyStatus(status: string): string {
  return status.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function syncTone(status: string, errors: number): "ok" | "warn" | "info" {
  if (status === "pending") return "info";
  if (status === "failed") return "warn";
  if (status === "partial" || errors > 0) return "warn";
  return "ok";
}

