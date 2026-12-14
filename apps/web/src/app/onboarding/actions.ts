"use server";

import { redirect } from "next/navigation";

import { saveProfile } from "@/server/profile/actions";

import { parseProfileFormData } from "../profile/_parse-form";

export async function submitOnboarding(formData: FormData): Promise<void> {
  const parsed = parseProfileFormData(formData);
  if (!parsed.ok) {
    const issues = encodeURIComponent(parsed.issues.join("\n"));
    redirect(`/onboarding?error=validation&issues=${issues}`);
  }
  const result = await saveProfile(parsed.input);
  if (result.ok) {
    redirect("/");
  }
  if (result.error === "unauthorized") {
    redirect("/sign-in");
  }
  // result.error narrowed to "validation"
  const issues = encodeURIComponent(result.issues.join("\n"));
  redirect(`/onboarding?error=validation&issues=${issues}`);
}
