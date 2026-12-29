"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

type Rules = { enabled: boolean; interval_minutes: number; require_to_open: boolean };

/** The CEO's location check rules, in HRMS settings. */
export function LocationSettings() {
  const [rules, setRules] = useState<Rules | null>(null);
  const [every, setEvery] = useState("30");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/hrms/attendance/location").then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.rules) { setRules(j.rules); setEvery(String(j.rules.interval_minutes)); }
    });
  }, []);

  async function save(patch: Partial<Rules>) {
    setBusy(true);
    const res = await fetch("/api/hrms/attendance/location", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(j.error ?? "Could not save"); return; }
    setRules(j.rules);
    setEvery(String(j.rules.interval_minutes));
    toast.success("Location checks saved");
  }

  return (
    <section>
      <h2 className="text-sm font-semibold">Location checks</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        On days someone clocks in from the app, their location is recorded at clock-in, at clock-out and at regular times in between, while the app is open.
        Missed checks are shown in <Link href="/dashboard/hrms/attendance?tab=locations" className="underline">Attendance, Locations</Link>. Scanner days are not checked: the scanner already shows they are in the office.
        People on No timings, freelancers, and anyone set to "Never checked" on their profile are not checked.
      </p>
      <div className="mt-3 divide-y rounded-xl border bg-card">
        <div className="flex items-center gap-4 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Check location during working hours</p>
            <p className="text-xs text-muted-foreground">Clocking in or out from the app also needs the location while this is on.</p>
          </div>
          <Switch aria-label="Location checks" checked={!!rules?.enabled} disabled={!rules || busy} onCheckedChange={(v) => save({ enabled: v })} />
        </div>
        <div className="flex items-center gap-4 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">How often</p>
            <p className="text-xs text-muted-foreground">Minutes between checks (5 to 240).</p>
          </div>
          <Input type="number" min={5} max={240} value={every} onChange={(e) => setEvery(e.target.value)} className="w-24" disabled={!rules || busy} />
          <Button size="sm" variant="outline" disabled={!rules || busy || every === String(rules?.interval_minutes)} onClick={() => save({ interval_minutes: Number(every) })}>Save</Button>
        </div>
        <div className="flex items-center gap-4 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Location needed to open HRMS</p>
            <p className="text-xs text-muted-foreground">With location off, HRMS shows only a "Turn on location" screen.</p>
          </div>
          <Switch aria-label="Location needed to open HRMS" checked={!!rules?.require_to_open} disabled={!rules || busy} onCheckedChange={(v) => save({ require_to_open: v })} />
        </div>
      </div>
    </section>
  );
}
