interface Props {
  error?: string | undefined;
  issues?: string | undefined;
}

// Renders the `?error=...&issues=...` redirect payload from a failed
// onboarding/profile action. Per post-Phase-4 review item #6:
// surfacing the issues prevents the "form silently does nothing" failure
// mode for invalid POSTs.
export function ValidationErrorBlock({ error, issues }: Props) {
  if (!error) return null;
  const lines = issues ? decodeURIComponent(issues).split("\n").filter(Boolean) : [];
  return (
    <div
      role="alert"
      className="rounded-md border border-status-risk/50 bg-status-risk/10 p-4 text-sm"
    >
      <p className="font-medium">
        {error === "validation"
          ? "Some fields failed validation."
          : `Save failed: ${error}.`}
      </p>
      {lines.length > 0 ? (
        <ul className="mt-2 list-disc pl-5">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
