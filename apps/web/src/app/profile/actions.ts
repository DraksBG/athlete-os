"use server";

import { redirect } from "next/navigation";

import { saveProfile } from "@/server/profile/actions";

import { parseProfileFormData } from "./_parse-form";

export async function submitProfileEdit(formData: FormData): Promise<void> {
  const parsed = parseProfileFormData(formData);
  if (!parsed.ok) {
    const issues = encodeURIComponent(parsed.issues.join("\n"));
    redirect(`/profile?error=validation&issues=${issues}`);
  }
  const result = await saveProfile(parsed.input);
  if (result.ok) {
    redirect("/profile?saved=1");
  }
  if (result.error === "unauthorized") {
    redirect("/sign-in");
  }
  // result.error narrowed to "validation"
  const issues = encodeURIComponent(result.issues.join("\n"));
  redirect(`/profile?error=validation&issues=${issues}`);
}
