"use server";

import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";

import { auth } from "@/server/auth";
import {
  isOwnerEmail,
  NotOwnerEmailError,
  normalizeEmail,
} from "@/server/auth/owner-allowlist";

export async function signInWithMagicLink(formData: FormData): Promise<void> {
  const raw = formData.get("email");
  if (typeof raw !== "string" || raw.length === 0) {
    redirect("/sign-in?error=not_owner");
  }
  const email = normalizeEmail(raw);

  // Owner allowlist check at the action layer too — defense in depth on top
  // of the magic-link plugin's `sendMagicLink` callback.
  if (!isOwnerEmail(email)) {
    redirect("/sign-in?error=not_owner");
  }

  try {
    // Better Auth's `api.*` calls require a Headers argument even though we
    // pass nothing meaningful from the form — better-call validates its
    // presence at the framework layer.
    await auth.api.signInMagicLink({
      body: { email, callbackURL: "/" },
      headers: await headers(),
    });
  } catch (err) {
    // Let Next's own redirect/notFound throws bubble out unchanged.
    unstable_rethrow(err);
    if (err instanceof NotOwnerEmailError) {
      redirect("/sign-in?error=not_owner");
    }
    // eslint-disable-next-line no-console
    console.error("[sign-in] auth.api.signInMagicLink failed", err);
    redirect("/sign-in?error=send_failed");
  }

  redirect("/sign-in?sent=1");
}
