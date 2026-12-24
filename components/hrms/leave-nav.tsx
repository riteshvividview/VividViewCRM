"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { hrmsFeatureForPath, hrmsFeatureKey } from "@/lib/hrms/features";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/dashboard/hrms/leaves", label: "Requests" },
  { href: "/dashboard/hrms/leaves/balances", label: "Balances", hr: true },
  { href: "/dashboard/hrms/comp-off", label: "Comp-off" },
  { href: "/dashboard/hrms/wfh", label: "Work from home" },
  { href: "/dashboard/hrms/leaves/holidays", label: "Holidays", hr: true },
  { href: "/dashboard/hrms/leaves/types", label: "Leave types", hr: true },
  { href: "/dashboard/hrms/leaves/policies", label: "Policies", hr: true },
];

/** Everything about leave, one click apart. Shown on top of each leave page. */
export function LeaveNav() {
  const path = usePathname();
  const profile = useShellProfile();
  const role = profile?.role;
  const isOn = (href: string) => { const f = hrmsFeatureForPath(href); return !f || !!profile?.features?.includes(hrmsFeatureKey(f.key)); };
  const hr = role === "super_admin" || role === "hr";
  return (
    <nav aria-label="Leaves" className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border">
      {TABS.filter((t) => (hr || !t.hr) && isOn(t.href)).map((t) => {
        const active = path === t.href;
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
            className={cn("inline-flex items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
