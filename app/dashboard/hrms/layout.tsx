"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Users } from "@/components/shared/fa-icons";
import { isComingSoonApp } from "@/lib/rbac/modules";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { hrmsFeatureForPath, hrmsFeatureKey } from "@/lib/hrms/features";
import type { UserRole } from "@/types";
import { useEffect } from "react";
import { LocationGate } from "@/components/hrms/location-checks";
import { markHrmsWelcomed } from "@/components/hrms/hrms-welcome-confetti";

/** HRMS is open only to some roles for now (openTo in lib/rbac/modules.ts): everyone else sees this notice on every HRMS page. */
export default function HrmsLayout({ children }: { children: React.ReactNode }) {
  const profile = useShellProfile();
  const role = (profile?.role ?? "employee") as UserRole;
  const off = hrmsFeatureForPath(usePathname());
  // Opened HRMS once: the launcher card stops its welcome confetti.
  useEffect(() => { markHrmsWelcomed(profile?.user_id); }, [profile?.user_id]);
  if (!isComingSoonApp("hrms", role, profile?.user_id)) {
    if (!off || profile?.features?.includes(hrmsFeatureKey(off.key))) return <LocationGate>{children}</LocationGate>;
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4 text-center">
        <div className="max-w-md">
          <h1 className="text-xl font-semibold">{off.label} is switched off</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {role === "super_admin" ? "You can switch it on in HRMS settings. Nothing was deleted." : "A super admin can switch it on when it is needed."}
          </p>
          <Link href={role === "super_admin" ? "/dashboard/hrms/settings" : "/dashboard/hrms"} className="mt-5 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            {role === "super_admin" ? "Open HRMS settings" : "Back to HRMS home"}
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-violet-700 text-white shadow-lg">
          <Users className="h-7 w-7" />
        </span>
        <p className="mt-6 inline-flex rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">Coming soon</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">HRMS is on its way</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Attendance, leave, payroll and the rest of HR are being finished. You will find them here once they are ready.
        </p>
        <Link href="/dashboard" className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          <ArrowLeft className="h-3.5 w-3.5" />Back to apps
        </Link>
      </div>
    </div>
  );
}
