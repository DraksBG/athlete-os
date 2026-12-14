import { signInWithMagicLink } from "./actions";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{ sent?: string; error?: string }>;
}

export default async function SignInPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const sent = params.sent === "1";
  const error = params.error;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-6 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">AthleteOS</h1>
      <p className="text-foreground-secondary text-sm text-center">
        Single-owner sign-in. Enter the owner email to receive a magic link.
      </p>

      {sent ? (
        <div className="w-full rounded-md border border-status-good/50 bg-status-good/10 p-4 text-sm">
          Magic link sent. Check your inbox (or the dev console) and click the
          link to sign in.
        </div>
      ) : null}

      {error ? (
        <div className="w-full rounded-md border border-status-risk/50 bg-status-risk/10 p-4 text-sm">
          {error === "not_owner"
            ? "That email is not authorized to sign in."
            : error === "send_failed"
              ? "Could not send the magic link. Try again in a moment."
              : "Sign-in failed."}
        </div>
      ) : null}

      <form action={signInWithMagicLink} className="flex w-full flex-col gap-3">
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="rounded-md border border-border-strong bg-background-elevated px-3 py-2"
        />
        <button
          type="submit"
          className="rounded-md bg-foreground px-3 py-2 text-sm font-semibold text-background"
        >
          Send magic link
        </button>
      </form>
    </main>
  );
}
