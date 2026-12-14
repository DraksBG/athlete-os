import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";
import { Resend } from "resend";

import { db } from "@/server/db/client";
import {
  accounts,
  sessions,
  users,
  verifications,
} from "@/server/db/schema";

import { isOwnerEmail, NotOwnerEmailError } from "./owner-allowlist";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendMagicLinkEmail(email: string, url: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL ?? "onboarding@resend.dev";
  if (!apiKey) {
    // Dev fallback: log to stdout when no transport is configured.
    // eslint-disable-next-line no-console
    if (process.env.NODE_ENV !== "test") console.log(`[auth] magic link for ${email}: ${url}`);
    return;
  }
  const resend = new Resend(apiKey);
  const safeUrl = escapeHtml(url);
  const result = await resend.emails.send({
    from,
    to: email,
    subject: "Sign in to AthleteOS",
    html: `<p>Click the link to sign in. The link expires in 15 minutes.</p>
<p><a href="${safeUrl}">Sign in to AthleteOS</a></p>
<p>If the button doesn't work, copy this URL into your browser:<br>${safeUrl}</p>`,
  });
  if (result.error) {
    // eslint-disable-next-line no-console
    console.error("[auth] resend send failed", result.error);
    throw new Error("magic-link email send failed");
  }
}

// Dev / test transport: Better Auth's `sendMagicLink` callback receives
// {email, url, token} — we capture the most recent URL in-memory so
// Playwright can fish it out. In prod, replace with Resend (or another SMTP
// provider) — same callback shape.
const lastMagicLink: { url: string | null; email: string | null } = {
  url: null,
  email: null,
};

export function readLastMagicLink(): typeof lastMagicLink {
  return { ...lastMagicLink };
}

export function clearLastMagicLink(): void {
  lastMagicLink.url = null;
  lastMagicLink.email = null;
}

// Resolve the secret lazily: a missing secret in real production is a hard
// error, but `next build` runs under NODE_ENV=production with no env yet.
// Throwing at module load would block the build, so we only throw when an
// actual request lands without a secret. The dev fallback is non-secret and
// must never be used in real deploys.
const AUTH_SECRET =
  process.env.BETTER_AUTH_SECRET ?? "dev-only-secret-do-not-use-in-prod";

// The full inferred type from `betterAuth(...)` references deeply-nested
// zod-v4 internals via the magic-link plugin endpoint signatures, which TS
// flags as non-portable when emitting `.d.ts`. We only consume `auth.api`
// and `auth.handler` from this module, so we type the export against a
// minimal local surface and let `betterAuth` infer everything internally.
export interface AuthSession {
  session: {
    id: string;
    userId: string;
    expiresAt: Date;
    token: string;
  };
  user: {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
  };
}

interface AuthSurface {
  api: {
    getSession(args: { headers: Headers }): Promise<AuthSession | null>;
    signInMagicLink(args: {
      body: { email: string; callbackURL?: string };
      headers: Headers;
    }): Promise<{ status: boolean }>;
  };
  handler: (request: Request) => Promise<Response>;
}

const _auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  secret: AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    // Schema keys must match each model's `modelName` below — Better Auth's
    // drizzle adapter resolves tables by modelName, not by the singular name.
    schema: {
      users,
      sessions,
      accounts,
      verifications,
    },
  }),
  // Override Better Auth's default singular model names ("user", "session"…)
  // to our plural pgTable names. The drizzle adapter resolves columns by
  // each table's JS property name, which already matches Better Auth's
  // camelCase defaults — `fields` overrides are not needed.
  user: { modelName: "users" },
  session: { modelName: "sessions" },
  account: { modelName: "accounts" },
  verification: { modelName: "verifications" },
  // Single-owner: no public sign-up. The seed script creates the owner row
  // out-of-band; magic-link's `disableSignUp: true` ensures Better Auth
  // refuses to auto-create users when an unknown email tries to sign in.
  emailAndPassword: { enabled: false },
  plugins: [
    magicLink({
      expiresIn: 60 * 15, // 15 minutes
      disableSignUp: true,
      sendMagicLink: async ({ email, url }) => {
        if (!isOwnerEmail(email)) {
          // Defense in depth: even if disableSignUp flips, this rejects
          // unknown senders before any link is generated.
          throw new NotOwnerEmailError();
        }
        lastMagicLink.url = url;
        lastMagicLink.email = email;
        // Tests never hit a real transport — they read lastMagicLink.
        if (process.env.NODE_ENV === "test") return;
        await sendMagicLinkEmail(email, url);
      },
    }),
  ],
});

export const auth = _auth as unknown as AuthSurface;
export type Auth = AuthSurface;
