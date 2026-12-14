// Skeleton mirrors the Today grid so the page doesn't reflow on hydration.
export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-screen-lg px-4 pb-16 pt-8">
      <header className="mb-6">
        <div className="h-3 w-24 animate-pulse rounded bg-background-elevated" />
        <div className="mt-2 h-8 w-40 animate-pulse rounded bg-background-elevated" />
      </header>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-44 animate-pulse rounded-card border border-border bg-background-surface"
          />
        ))}
      </div>
    </main>
  );
}
