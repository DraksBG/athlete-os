// Per-activity detail page. Server component; reads via the user-scoped
// reader so unknown / other-user IDs render the same 404 shell.

import Link from "next/link";
import { notFound } from "next/navigation";

import { getActivityForUser } from "@/server/activities/reader";
import { db } from "@/server/db/client";
import { readProfileForCurrentUser } from "@/server/profile/actions";

import {
  formatDateLong,
  formatDistanceKm,
  formatDuration,
  formatHr,
  formatNumber,
  formatPace,
  formatTime,
  formatType,
} from "../_format";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

interface FieldRow {
  label: string;
  value: string;
}

function buildFields(activity: Awaited<ReturnType<typeof getActivityForUser>>): {
  primary: FieldRow[];
  effort: FieldRow[];
  meta: FieldRow[];
} {
  if (!activity) return { primary: [], effort: [], meta: [] };
  return {
    primary: [
      { label: "Distance", value: formatDistanceKm(activity.distanceMeters) },
      { label: "Duration", value: formatDuration(activity.durationSeconds) },
      {
        label: "Moving time",
        value: formatDuration(activity.movingDurationSeconds),
      },
      { label: "Avg pace", value: formatPace(activity.avgPaceSecPerKm) },
      { label: "Best pace", value: formatPace(activity.bestPaceSecPerKm) },
      {
        label: "Elev. gain",
        value: formatNumber(activity.elevationGainMeters, " m"),
      },
    ],
    effort: [
      { label: "Avg HR", value: formatHr(activity.avgHr) },
      { label: "Max HR", value: formatHr(activity.maxHr) },
      { label: "Avg power", value: formatNumber(activity.avgPower, " W") },
      { label: "Max power", value: formatNumber(activity.maxPower, " W") },
      { label: "Avg cadence", value: formatNumber(activity.avgCadence, " spm") },
      { label: "Calories", value: formatNumber(activity.calories, " kcal") },
    ],
    meta: [
      { label: "Training load", value: formatNumber(activity.trainingLoad) },
      {
        label: "Aerobic TE",
        value: formatNumber(activity.aerobicTrainingEffect),
      },
      {
        label: "Anaerobic TE",
        value: formatNumber(activity.anaerobicTrainingEffect),
      },
      {
        label: "Recovery time",
        value: formatNumber(activity.recoveryTimeHours, "h"),
      },
    ],
  };
}

export default async function ActivityDetailPage({ params }: PageProps) {
  const { id } = await params;
  const profile = await readProfileForCurrentUser();
  if (!profile) {
    throw new Error("Authenticated layout should have redirected before reaching here");
  }
  const activity = await getActivityForUser(db, profile.userId, id);
  if (!activity) notFound();

  const fields = buildFields(activity);

  return (
    <div className="mx-auto w-full max-w-screen-lg px-4 pb-16 pt-8">
      <Link
        href="/trainings"
        className="text-foreground-secondary hover:text-foreground mb-4 inline-block text-sm"
      >
        ← All trainings
      </Link>

      <header className="mb-8">
        <p className="text-foreground-secondary text-xs uppercase tracking-widest">
          {formatType(activity.type)} · {formatDateLong(activity.startedAt)} ·{" "}
          {formatTime(activity.startedAt)}
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          {activity.title ?? formatType(activity.type)}
        </h1>
      </header>

      <Section title="Effort">{fields.primary}</Section>
      <Section title="Heart rate & power">{fields.effort}</Section>
      <Section title="Training stress">{fields.meta}</Section>

      {activity.notes ? (
        <Section title="Notes">
          {[{ label: "", value: activity.notes }]}
        </Section>
      ) : null}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: FieldRow[];
}) {
  if (children.length === 0) return null;
  return (
    <section className="mb-8">
      <h2 className="text-foreground-secondary mb-3 text-xs uppercase tracking-widest">
        {title}
      </h2>
      <dl className="border-border-strong grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border p-5 sm:grid-cols-3">
        {children.map((f) => (
          <div key={f.label}>
            {f.label ? (
              <dt className="text-foreground-secondary text-xs uppercase tracking-widest">
                {f.label}
              </dt>
            ) : null}
            <dd className="text-foreground mt-1">{f.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
