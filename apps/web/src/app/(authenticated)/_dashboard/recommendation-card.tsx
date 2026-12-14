"use client";

// Phase 7.4 — Today&apos;s recommendation card. Renders the deterministic
// recommendation produced by `apps/web/src/server/recommendation/`.
// Reads only display-ready strings; no DB shapes leak.
//
// Client-component since the refresh button + AI re-fetch happen via
// fetch() and update local state without a full page reload (per user
// feedback: in-place refresh + toast).

import { useState, useTransition } from "react";

import { useToast } from "@/components/toast";
import type { RecommendationView } from "@/server/recommendation/reader";

const RUN_HINT = "No data yet — submit a check-in or run a Garmin sync.";

const ZONE_LABEL: Record<RecommendationView["readinessZone"], string> = {
  prime: "Prime",
  good: "Good",
  caution: "Caution",
  recovery: "Recovery",
  red_flag: "Red flag",
};

const ZONE_TONE: Record<RecommendationView["readinessZone"], string> = {
  prime: "text-status-success",
  good: "text-foreground",
  caution: "text-amber-400",
  recovery: "text-amber-400",
  red_flag: "text-status-risk",
};

const RISK_BADGE_TONE: Record<RecommendationView["riskLevel"], string> = {
  low: "border-border bg-background-elevated text-foreground-muted",
  medium: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  high: "border-status-risk/40 bg-status-risk/10 text-status-risk",
};

export interface RecommendationCardProps {
  data: RecommendationView | null;
  /** Header label. Defaults to "Today's recommendation". Set to "Tomorrow's
   *  projected plan" (or similar) when reusing the card for the forward view. */
  title?: string;
  /** Optional subtitle shown below the section header (e.g. provenance note
   *  for the forward-projection card). */
  subtitle?: string;
}

export function RecommendationCard({
  data: initialData,
  title = "Today's recommendation",
  subtitle,
}: RecommendationCardProps) {
  const [data, setData] = useState(initialData);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  const handleRefresh = () => {
    if (!data) return;
    startTransition(async () => {
      try {
        const res = await fetch("/api/recommendation/refresh", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ recommendationId: data.id }),
        });
        const body = (await res.json()) as
          | { ok: true; recommendation: RecommendationView; aiOk: boolean; aiReason: string | null }
          | { ok: false; error: string };
        if (!body.ok) {
          toast.push(`Refresh failed: ${body.error}`, "error");
          return;
        }
        setData(body.recommendation);
        if (body.aiOk) {
          const m = body.recommendation.aiModel ?? "model";
          toast.push(`Updated · ${m}`, "success");
        } else {
          toast.push(
            `Recomputed · AI skipped: ${body.aiReason ?? "unknown"}`,
            "info",
          );
        }
      } catch (err) {
        toast.push(
          `Refresh failed: ${err instanceof Error ? err.message : "network error"}`,
          "error",
        );
      }
    });
  };

  if (!data) {
    return (
      <section className="col-span-1 rounded-card border border-border bg-background-surface p-5 md:col-span-2 lg:col-span-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-foreground-secondary">
          {title}
        </h2>
        <p className="mt-3 text-sm text-foreground-muted">{RUN_HINT}</p>
      </section>
    );
  }
  const session = data.sessionDetails;
  return (
    <section className="col-span-1 rounded-card border border-border bg-background-surface p-5 md:col-span-2 lg:col-span-3">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-foreground-secondary">
          {title}
          {subtitle ? (
            <span className="ml-2 text-xs normal-case tracking-normal text-foreground-muted">
              · {subtitle}
            </span>
          ) : null}
        </h2>
        <div className="flex items-center gap-2">
          {data.isStale ? (
            <span className="rounded-[--radius-pill] border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-amber-400">
              Stale · as of {data.date}
            </span>
          ) : null}
          <span
            className={`rounded-[--radius-pill] border px-2 py-0.5 text-[10px] uppercase tracking-wide ${RISK_BADGE_TONE[data.riskLevel]}`}
          >
            {data.riskLevel} risk
          </span>
          <span className="rounded-[--radius-pill] border border-border bg-background-elevated px-2 py-0.5 text-[10px] uppercase tracking-wide text-foreground-muted">
            {data.confidence} confidence
          </span>
        </div>
      </header>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-foreground">
        {data.sessionTitle}
      </p>
      <p className="mt-1 text-sm text-foreground-secondary">
        Readiness <span className={`font-semibold ${ZONE_TONE[data.readinessZone]}`}>
          {data.readinessScore}/100 · {ZONE_LABEL[data.readinessZone]}
        </span>
      </p>

      {hasSessionDetails(session) ? (
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
          {session.durationMinutes != null && session.durationMinutes > 0 ? (
            <Stat label="Duration" value={`${session.durationMinutes} min`} />
          ) : null}
          {session.targetHrZone ? <Stat label="HR zone" value={session.targetHrZone} /> : null}
          {session.targetPace ? <Stat label="Pace" value={session.targetPace} /> : null}
          {session.strengthPrescription ? <Stat label="Strength" value={session.strengthPrescription} /> : null}
        </dl>
      ) : null}

      <div className="mt-5 rounded-card border border-border bg-background-elevated p-4">
        <p className="text-[11px] uppercase tracking-wide text-foreground-muted">
          AI explanation
          {data.aiProvider ? ` · ${data.aiProvider}` : ""}
          {data.aiModel ? ` / ${data.aiModel}` : ""}
        </p>
        {data.aiExplanation ? (
          <>
            <p className="mt-1 text-sm text-foreground">{data.aiExplanation}</p>
            <AiFollowUps output={data.aiOutput} />
          </>
        ) : (
          <p className="mt-1 text-sm text-foreground-muted italic">
            No AI explanation yet — click Refresh to generate one.
          </p>
        )}
      </div>

      {data.deterministicReasons.length > 0 ? (
        <details className="mt-5 group" open={data.riskLevel !== "low"}>
          <summary className="cursor-pointer text-xs uppercase tracking-wide text-foreground-muted">
            Why this recommendation? ({data.deterministicReasons.length} reasons)
          </summary>
          <div className="mt-2 space-y-2">
            <ReasonList label="Decision" items={data.deterministicReasons} tone="neutral" />
            {data.cautionSignals.length > 0 ? (
              <ReasonList label="Caution" items={data.cautionSignals} tone="warn" />
            ) : null}
            {data.positiveSignals.length > 0 ? (
              <ReasonList label="Positive signals" items={data.positiveSignals} tone="ok" />
            ) : null}
            {data.dataQualityWarnings.length > 0 ? (
              <ReasonList label="Data quality" items={data.dataQualityWarnings} tone="muted" />
            ) : null}
          </div>
        </details>
      ) : null}

      <button
        type="button"
        onClick={handleRefresh}
        disabled={pending}
        className="text-foreground-secondary hover:text-foreground mt-5 rounded-md border border-border bg-background-elevated px-3 py-1.5 text-xs uppercase tracking-wide transition-colors disabled:opacity-50"
      >
        {pending ? "Refreshing…" : "↻ Refresh recommendation"}
      </button>
    </section>
  );
}

function AiFollowUps({ output }: { output: RecommendationView["aiOutput"] }) {
  // Reader pre-validated against the AI Zod schema, so `output` is typed.
  if (!output || output.followUpQuestions.length === 0) return null;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-[11px] uppercase tracking-wide text-foreground-muted">
        Follow-up questions ({output.followUpQuestions.length})
      </summary>
      <ul className="mt-2 space-y-1 text-sm text-foreground-secondary">
        {output.followUpQuestions.map((q, i) => (
          <li key={i}>· {q}</li>
        ))}
      </ul>
    </details>
  );
}

function hasSessionDetails(s: RecommendationView["sessionDetails"]): boolean {
  return (s.durationMinutes != null && s.durationMinutes > 0)
    || s.targetHrZone !== null
    || s.targetPace !== null
    || s.strengthPrescription !== null;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-foreground-muted">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}

function ReasonList({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: "neutral" | "warn" | "ok" | "muted";
}) {
  const toneClass =
    tone === "warn"
      ? "text-status-risk"
      : tone === "ok"
        ? "text-status-success"
        : tone === "muted"
          ? "text-foreground-muted"
          : "text-foreground-secondary";
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-foreground-muted">{label}</p>
      <ul className={`mt-1 space-y-0.5 text-sm ${toneClass}`}>
        {items.map((item, i) => (
          <li key={i}>· {item}</li>
        ))}
      </ul>
    </div>
  );
}
