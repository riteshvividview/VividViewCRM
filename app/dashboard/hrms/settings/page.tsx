"use client";
import { LeaveApprovers } from "@/components/hrms/leave-approvers";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarOff, ChevronRight, Clock, Building2, Banknote, Fingerprint, Bell, PartyPopper, MapPin } from "@/components/shared/fa-icons";
import { PageHeader } from "@/components/shared/page-header";
import { Switch } from "@/components/ui/switch";
import { HRMS_FEATURES } from "@/lib/hrms/features";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { toast } from "sonner";
import { CycleSettings } from "@/components/hrms/cycle-settings";
import { KekaImport } from "@/components/hrms/keka-import";
import { LocationSettings } from "@/components/hrms/location-settings";

const SETUP = [
  { href: "/dashboard/hrms/leaves/types", icon: CalendarOff, label: "Leave types", desc: "Days per year and the rules for each kind of leave" },
  { href: "/dashboard/hrms/attendance/shifts", icon: Clock, label: "Shifts", desc: "Working hours and weekly days off" },
  { href: "/dashboard/hrms/leaves/holidays", icon: PartyPopper, label: "Holidays", desc: "The company's holiday calendar" },
  { href: "/dashboard/hrms/departments", icon: Building2, label: "Departments", desc: "Teams and their heads" },
  { href: "/dashboard/hrms/payroll?settings=1", icon: Banknote, label: "Payroll rules", desc: "PF, ESI, professional tax and TDS" },
  { href: "/dashboard/hrms/attendance/map", icon: MapPin, label: "Office locations", desc: "Where people check in from" },
  { href: "/dashboard/hrms/attendance/biometric", icon: Fingerprint, label: "Biometric devices", desc: "Add attendance from the fingerprint scanner's file" },
  { href: "/dashboard/settings?tab=notifications", icon: Bell, label: "Notifications", desc: "Choose how you hear about leave and HR requests" },
];

/** HRMS settings, super admins only: optional parts on or off, and every set-up screen in one place. */
export default function HrmsSettingsPage() {
  const router = useRouter();
  const isAdmin = useShellProfile()?.role === "super_admin";
  const [on, setOn] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/hrms/settings").then(async (r) => {
      const j = await r.json();
      if (r.ok) setOn(j.features); else toast.error(j.error ?? "Could not load settings");
    });
  }, [isAdmin]);

  if (!isAdmin) return <p className="py-16 text-center text-sm text-muted-foreground">Only a super admin can open HRMS settings.</p>;

  async function toggle(key: string, label: string, enabled: boolean) {
    setBusy(key);
    const res = await fetch("/api/hrms/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feature: key, enabled }) });
    const j = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { toast.error(j.error ?? "Could not save"); return; }
    setOn(j.features);
    toast.success(`${label} switched ${enabled ? "on" : "off"}`);
    router.refresh(); // the menu follows straight away
  }

  return (
    <div className="max-w-3xl space-y-8">
      <PageHeader title="HRMS settings" subtitle="Switch parts of HRMS on or off, and set up how it works" />

      <CycleSettings />

      <LocationSettings />

      <LeaveApprovers />

      <section>
        <h2 className="text-sm font-semibold">Optional features</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Switching one off hides it for everyone. Its records are kept and come back when you switch it on.</p>
        <div className="mt-3 divide-y rounded-xl border bg-card">
          {HRMS_FEATURES.map((f) => (
            <div key={f.key} className="flex items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{f.label}</p>
                <p className="text-xs text-muted-foreground">{f.description}</p>
              </div>
              <Switch aria-label={f.label} checked={!!on?.[f.key]} disabled={!on || busy === f.key} onCheckedChange={(v) => toggle(f.key, f.label, v)} />
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold">Set up</h2>
        <div className="mt-3 divide-y rounded-xl border bg-card">
          {SETUP.map((s) => (
            <Link key={s.label} href={s.href} className="flex items-center gap-4 p-4 transition-colors hover:bg-muted/40">
              <s.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="block text-xs text-muted-foreground">{s.desc}</span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold">Import from Keka</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Copies records from Keka. Keka is only read, never changed. Days already in HRMS are kept.</p>
        <div className="mt-3"><KekaImport /></div>
      </section>
    </div>
  );
}
