/**
 * Owner-email allowlist for AthleteOS.
 *
 * Per pre-Phase-4 design review: there is no public sign-up. Magic-link
 * requests are accepted ONLY for the configured owner email. The check
 * normalizes both sides (trim + lowercase) so case variations like
 * "Owner@x.com" vs "owner@x.com" are treated as the same address. The
 * `users_email_lower_unique` Postgres index is the second line of defense.
 *
 * Production fails closed if `ATHLETEOS_OWNER_EMAIL` is missing.
 */

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function readOwnerEmail(): string {
  const raw = process.env.ATHLETEOS_OWNER_EMAIL;
  if (!raw) {
    throw new Error(
      "ATHLETEOS_OWNER_EMAIL must be set — single-owner sign-in is unconfigured",
    );
  }
  return normalizeEmail(raw);
}

export function isOwnerEmail(candidate: string, ownerEmail?: string): boolean {
  const owner = ownerEmail ?? readOwnerEmail();
  return normalizeEmail(candidate) === owner;
}

export class NotOwnerEmailError extends Error {
  constructor() {
    super("Email is not authorized for sign-in");
    this.name = "NotOwnerEmailError";
  }
}
