// Phase 5 — Today dashboard. RSC; reads canonical tables only (Phase 7 §15).
// Per pre-Phase-5 design review item 5: page-level error.tsx covers query failures
// for V1; per-card boundaries are deferred until a query becomes flaky enough
// to need them. Per item 7: no nav header until /trends or /activities ships.

import { db } from "@/server/db/client";
import { readDashboardForUser } from "@/server/dashboard/reader";
import { readProfileForCurrentUser } from "@/server/profile/actions";

import {
  ActivityCard,
  HrvCard,
  RhrCard,
  SleepCard,
  SyncCard,
  VolumeCard,
} from "./_dashboard/cards";
import { CheckinForm } from "./_dashboard/checkin-form";
import { RecommendationCard } from "./_dashboard/recommendation-card";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  // The (authenticated) layout already enforces session + completedAt, so
  // profile is non-null here. We re-read it once to pick up the timezone.
  const profile = await readProfileForCurrentUser();
  if (!profile) {
    throw new Error("Authenticated layout should have redirected before reaching here");
  }
  const now = new Date();
  const snapshot = await readDashboardForUser(
    db,
    profile.userId,
    now,
    profile.timezone,
  );

  return (
    <main className="mx-auto w-full max-w-screen-lg px-4 pb-16 pt-8">
      <header className="mb-6">
        <p className="text-xs uppercase tracking-[0.2em] text-foreground-muted">
          {snapshot.tz === "UTC" ? "today (UTC)" : `today · ${snapshot.tz}`}
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-foreground">
          {snapshot.todayLocal}
        </h1>
      </header>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <RecommendationCard data={snapshot.recommendation} />
        <RecommendationCard
          data={snapshot.recommendation}
          title="Tomorrow's projected plan"
          subtitle="based on today's recovery — refreshes after tomorrow's sync"
        />
        <CheckinForm />
        <ActivityCard data={snapshot.latestActivity} now={now} />
        <VolumeCard data={snapshot.weekVolume} />
        <SleepCard
          data={snapshot.recoveryAnalytics?.sleep ?? null}
          forDate={snapshot.recoveryAnalytics?.date ?? null}
          isStale={snapshot.recoveryAnalytics?.isStale ?? false}
        />
        <HrvCard
          data={snapshot.recoveryAnalytics?.hrv ?? null}
          forDate={snapshot.recoveryAnalytics?.date ?? null}
          isStale={snapshot.recoveryAnalytics?.isStale ?? false}
        />
        <RhrCard
          data={snapshot.recoveryAnalytics?.rhr ?? null}
          forDate={snapshot.recoveryAnalytics?.date ?? null}
          isStale={snapshot.recoveryAnalytics?.isStale ?? false}
        />
        <SyncCard data={snapshot.latestSync} now={now} />
      </div>
    </main>
  );
}
