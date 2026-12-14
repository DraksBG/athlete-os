import { redirect } from "next/navigation";

import { readProfileForCurrentUser } from "@/server/profile/actions";

import { ProfileForm } from "../profile/_form";
import { ValidationErrorBlock } from "../profile/_validation-errors";
import { submitOnboarding } from "./actions";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{ error?: string; issues?: string }>;
}

export default async function OnboardingPage({ searchParams }: PageProps) {
  // If the profile already exists and is complete, send the user home —
  // /onboarding is for the first-time fill only. Edits happen on /profile.
  const existing = await readProfileForCurrentUser();
  if (existing?.completedAt) redirect("/");

  const params = await searchParams;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Set up your athlete profile
        </h1>
        <p className="text-foreground-secondary text-sm">
          One-time setup. AthleteOS uses these fields as recommendation context
          (training load tolerance, weekly volume targets, injury notes).
        </p>
      </header>

      <ValidationErrorBlock error={params.error} issues={params.issues} />

      <ProfileForm action={submitOnboarding} submitLabel="Complete onboarding" />
    </main>
  );
}
