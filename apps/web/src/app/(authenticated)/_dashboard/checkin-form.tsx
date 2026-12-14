// Phase 7.4 — Daily check-in form. Submits to the `submitCheckin` server
// action; on success the page reloads (RSC re-render) and the recommendation
// card reflects the new inputs.

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { submitCheckin } from "@/server/recommendation/checkin-action";

export function CheckinForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [open, setOpen] = useState(false);

  function handleSubmit(form: HTMLFormElement) {
    const fd = new FormData(form);
    startTransition(async () => {
      try {
        const result = await submitCheckin(fd);
        if (result.ok) {
          setStatus({ ok: true, message: `Check-in saved for ${result.date}` });
          form.reset();
          // Per post-impl SHOULD-FIX #9: prefer router.refresh() over a full
          // page reload — refetches RSC tree without reloading client JS.
          router.refresh();
        } else {
          setStatus({ ok: false, message: result.error });
        }
      } catch (err) {
        setStatus({ ok: false, message: err instanceof Error ? err.message : "Failed to submit" });
      }
    });
  }

  return (
    <section className="col-span-1 rounded-card border border-border bg-background-surface p-5 md:col-span-2 lg:col-span-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-baseline justify-between gap-3 text-left"
      >
        <h2 className="text-sm font-medium uppercase tracking-wide text-foreground-secondary">
          Daily check-in
        </h2>
        <span className="text-xs text-foreground-muted">{open ? "hide" : "open form"}</span>
      </button>
      {open ? (
        <form
          className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit(e.currentTarget);
          }}
        >
          <Field name="fatigue" label="Fatigue (1-10)" min={1} max={10} hint="10 = exhausted" />
          <Field name="soreness" label="Soreness (1-10)" min={1} max={10} hint="10 = very sore" />
          <Field name="motivation" label="Motivation (1-10)" min={1} max={10} hint="10 = highly motivated" />
          <Field name="mood" label="Mood (1-10)" min={1} max={10} hint="10 = great" />
          <Field name="painScore" label="Pain (0-10)" min={0} max={10} hint="0 = none, ≥6 blocks hard" />
          <label className="flex items-center gap-2 text-sm text-foreground-secondary">
            <input type="checkbox" name="illnessSymptoms" className="h-4 w-4" />
            Illness symptoms today
          </label>
          <label className="md:col-span-2 text-sm text-foreground-secondary">
            <span className="block text-[11px] uppercase tracking-wide text-foreground-muted">
              Pain location (optional)
            </span>
            <input
              type="text"
              name="painLocation"
              maxLength={200}
              className="mt-1 w-full rounded-card border border-border bg-background-elevated p-2 text-sm text-foreground"
            />
          </label>
          <label className="md:col-span-2 text-sm text-foreground-secondary">
            <span className="block text-[11px] uppercase tracking-wide text-foreground-muted">
              Notes (optional)
            </span>
            <textarea
              name="notes"
              rows={3}
              maxLength={2000}
              className="mt-1 w-full rounded-card border border-border bg-background-elevated p-2 text-sm text-foreground"
            />
          </label>
          <div className="md:col-span-2 flex items-center justify-between gap-3">
            {status ? (
              <p className={`text-sm ${status.ok ? "text-status-success" : "text-status-risk"}`}>
                {status.message}
              </p>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={isPending}
              className="rounded-card border border-border bg-background-elevated px-4 py-2 text-sm font-medium text-foreground hover:bg-background-surface disabled:opacity-50"
            >
              {isPending ? "Saving…" : "Save check-in"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function Field({
  name,
  label,
  min,
  max,
  hint,
}: {
  name: string;
  label: string;
  min: number;
  max: number;
  hint: string;
}) {
  return (
    <label className="text-sm text-foreground-secondary">
      <span className="block text-[11px] uppercase tracking-wide text-foreground-muted">
        {label}
      </span>
      <input
        type="number"
        name={name}
        min={min}
        max={max}
        className="mt-1 w-full rounded-card border border-border bg-background-elevated p-2 text-sm text-foreground"
      />
      <span className="text-[11px] text-foreground-muted">{hint}</span>
    </label>
  );
}
