"use client";

// Page-level error boundary. Per pre-Phase-5 design review item 4 we keep this
// at page granularity for V1 and revisit per-card boundaries when a query
// becomes flaky enough to need them.

import { useEffect } from "react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("[dashboard] render failed", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-screen-md flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold text-foreground">
        Couldn&apos;t load your dashboard
      </h1>
      <p className="text-sm text-foreground-secondary">
        Something went wrong fetching your latest data. Try again, or check the
        sync logs if the problem persists.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-2 rounded-[--radius-pill] border border-border-strong bg-background-elevated px-4 py-2 text-sm font-medium text-foreground transition hover:bg-background-surface"
      >
        Retry
      </button>
    </main>
  );
}
