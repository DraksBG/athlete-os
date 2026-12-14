import { redirect } from "next/navigation";

import { readProfileForCurrentUser } from "@/server/profile/actions";

import { ProfileForm } from "./_form";
import { submitProfileEdit } from "./actions";
import { ValidationErrorBlock } from "./_validation-errors";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{ saved?: string; error?: string; issues?: string }>;
}

export default async function ProfilePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const existing = await readProfileForCurrentUser();
  if (!existing?.completedAt) redirect("/onboarding");

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Profile</h1>
        <p className="text-foreground-secondary text-sm">
          Update your athlete profile. Changes apply to subsequent recommendations.
        </p>
      </header>

      {params.saved === "1" ? (
        <div className="rounded-md border border-status-good/50 bg-status-good/10 p-3 text-sm">
          Saved.
        </div>
      ) : null}

      <ValidationErrorBlock error={params.error} issues={params.issues} />

      <ProfileForm
        action={submitProfileEdit}
        submitLabel="Save changes"
        defaults={{
          dateOfBirth: existing.dateOfBirth ?? "",
          sex: existing.sex ?? "",
          heightCm: existing.heightCm,
          currentWeightKg: existing.currentWeightKg ?? "",
          targetWeightKg: existing.targetWeightKg ?? "",
          estimatedBodyFatPct: existing.estimatedBodyFatPct ?? "",
          trainingGoal: existing.trainingGoal,
          experienceLevel: existing.experienceLevel,
          preferredTrainingDays:
            (existing.preferredTrainingDays as string[] | null) ?? [],
          preferredStrengthDays:
            (existing.preferredStrengthDays as string[] | null) ?? [],
          preferredRunDays: (existing.preferredRunDays as string[] | null) ?? [],
          maxWeeklyTrainingDays: existing.maxWeeklyTrainingDays ?? "",
          maxWeeklyRunKm: existing.maxWeeklyRunKm ?? "",
          timezone: existing.timezone ?? "",
          injuryNotes: existing.injuryNotes ?? "",
          healthNotes: existing.healthNotes ?? "",
        }}
      />
    </main>
  );
}
