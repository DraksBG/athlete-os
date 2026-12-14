import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { Sidebar } from "@/components/sidebar";
import { Toaster } from "@/components/toast";
import { readProfileForCurrentUser } from "@/server/profile/actions";

// Profile-completeness gate. Per pre-Phase-4 design review item #4:
// gate on `completedAt`, NOT on row presence — an abandoned partial row
// would otherwise unlock the rest of the app.
//
// This layout wraps every "needs a complete profile" route. /onboarding,
// /profile, and /sign-in are deliberately OUTSIDE this group so they
// can't trigger redirect loops.
export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const profile = await readProfileForCurrentUser();
  if (!profile?.completedAt) {
    redirect("/onboarding");
  }
  return (
    <Toaster>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex-1">{children}</main>
      </div>
    </Toaster>
  );
}
