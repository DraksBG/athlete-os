"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  href: string;
  label: string;
}

const NAV: ReadonlyArray<NavItem> = [
  { href: "/", label: "Dashboard" },
  { href: "/trainings", label: "Trainings" },
  { href: "/profile", label: "Profile" },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="border-border-strong bg-background w-56 shrink-0 border-r p-4">
      <Link href="/" className="mb-8 block text-lg font-semibold tracking-tight">
        AthleteOS
      </Link>
      <nav className="flex flex-col gap-1">
        {NAV.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              data-active={active}
              className="hover:bg-background-elevated data-[active=true]:bg-background-elevated data-[active=true]:text-foreground text-foreground-secondary rounded-md px-3 py-2 text-sm transition-colors"
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
