"use server";

import type { ProfileInput } from "@athleteos/schemas/profile";

import { db } from "@/server/db/client";

import { requireSession } from "../auth/session";
import {
  readProfileCore,
  saveProfileCore,
  type SaveProfileResult,
} from "./save-profile";

// Server-action wrappers: thin one-arg adapters around the testable core.
// Production callers use these; tests import save-profile.ts directly with
// stub deps.

export async function saveProfile(input: ProfileInput): Promise<SaveProfileResult> {
  return saveProfileCore(input, { db, getSession: requireSession });
}

export async function readProfileForCurrentUser() {
  return readProfileCore({ db, getSession: requireSession });
}
