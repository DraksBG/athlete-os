// Trainings list — last 90 days of activities.

import Link from "next/link";

import { getActivitiesForUser } from "@/server/activities/reader";
import { db } from "@/server/db/client";
import { readProfileForCurrentUser } from "@/server/profile/actions";

import {
  formatDateLong,
  formatDistanceKm,
  formatDuration,
  formatHr,
  formatNumber,
  formatPace,
  formatType,
} from "./_format";

export const dynamic = "force-dynamic";

export default async function TrainingsPage() {
  const profile = await readProfileForCurrentUser();
  if (!profile) {
    throw new Error("Authenticated layout should have redirected before reaching here");
  }
  const activities = await getActivitiesForUser(db, profile.userId, {
    sinceDays: 90,
    limit: 200,
  });

  return (
    <div className="mx-auto w-full max-w-screen-lg px-4 pb-16 pt-8">
      <header className="mb-6">
        <p className="text-foreground-secondary text-xs uppercase tracking-widest">
          Last 90 days · {profile.timezone}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Trainings</h1>
      </header>

      {activities.length === 0 ? (
        <div className="border-border-strong rounded-xl border p-8 text-center">
          <p className="text-foreground-secondary">
            No activities in the last 90 days. Run the Garmin sync worker to
            populate this view.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {activities.map((a) => (
            <li
              key={a.id}
              className="border-border-strong bg-background-elevated/40 rounded-xl border"
            >
              <Link
                href={`/trainings/${a.id}`}
                className="hover:bg-background-elevated block rounded-xl p-5 transition-colors"
              >
                <div className="mb-2 flex items-baseline justify-between gap-4">
                  <div>
                    <p className="text-foreground-secondary text-xs uppercase tracking-widest">
                      {formatType(a.type)} · {formatDateLong(a.startedAt)}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold">
                      {a.title ?? formatType(a.type)}
                    </h2>
                  </div>
                  <p className="text-foreground-secondary shrink-0 text-sm">
                    {formatDistanceKm(a.distanceMeters)} ·{" "}
                    {formatDuration(a.durationSeconds)}
                  </p>
                </div>
                <dl className="text-foreground-secondary grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-xs uppercase tracking-widest">Avg HR</dt>
                    <dd className="text-foreground">{formatHr(a.avgHr)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-widest">Pace</dt>
                    <dd className="text-foreground">
                      {formatPace(a.avgPaceSecPerKm)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-widest">Load</dt>
                    <dd className="text-foreground">
                      {formatNumber(a.trainingLoad)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-widest">TE</dt>
                    <dd className="text-foreground">
                      {formatNumber(a.aerobicTrainingEffect)}
                      {a.anaerobicTrainingEffect != null
                        ? ` / ${formatNumber(a.anaerobicTrainingEffect)}`
                        : ""}
                    </dd>
                  </div>
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
