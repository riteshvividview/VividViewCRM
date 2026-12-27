"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cycleOf } from "@/lib/hrms/cycle";
import { toast } from "sonner";

const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long" });

/** The monthly cycle for salary, attendance and leave, and which new joiners get leave straight away. */
export function CycleSettings() {
  const [form, setForm] = useState<{ start: string; joiner: string; basis: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/hrms/payroll/settings").then(async (r) => {
      const j = await r.json();
      if (r.ok) setForm({ start: String(j.settings.cycle_start_day), joiner: String(j.settings.joiner_cutoff_days), basis: String(j.settings.pay_days_basis ?? 0) });
      else toast.error(j.error ?? "Could not load the cycle");
    });
  }, []);

  const start = Number(form?.start);
  const valid = Number.isInteger(start) && start >= 1 && start <= 28;
  const now = valid ? cycleOf(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), start) : null;

  async function save() {
    if (!form) return;
    setBusy(true);
    const res = await fetch("/api/hrms/payroll/settings", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cycle_start_day: start, joiner_cutoff_days: Number(form.joiner), pay_days_basis: Number(form.basis) }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) toast.success("Cycle saved"); else toast.error(j.error ?? "Could not save");
  }

  return (
    <section>
      <h2 className="text-sm font-semibold">Monthly cycle</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">Salary, attendance and leave all follow it. New leave is given by itself on the first day of each cycle.</p>
      <div className="mt-3 grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cycle-start">Day of the month the cycle starts</Label>
          <Input id="cycle-start" type="number" min={1} max={28} value={form?.start ?? ""} disabled={!form} onChange={(e) => setForm((f) => f && { ...f, start: e.target.value })} />
          <p className="text-xs text-muted-foreground">{now ? `This cycle: ${day(now.from)} to ${day(now.to)}` : "Choose a day from 1 to 28"}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cycle-joiner">Days a new joiner has to get that cycle&apos;s leave</Label>
          <Input id="cycle-joiner" type="number" min={1} max={31} value={form?.joiner ?? ""} disabled={!form} onChange={(e) => setForm((f) => f && { ...f, joiner: e.target.value })} />
          <p className="text-xs text-muted-foreground">Counted from the first day of the cycle. Later joiners start with the next cycle.</p>
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="cycle-basis">Days in a pay month</Label>
          <select id="cycle-basis" className="h-10 rounded-md border bg-background px-3 text-sm" value={form?.basis ?? "0"} disabled={!form}
            onChange={(e) => setForm((f) => f && { ...f, basis: e.target.value })}>
            <option value="0">The cycle&apos;s calendar days (28 to 31)</option>
            <option value="25">25 days every month (as in Keka)</option>
            <option value="26">26 days every month</option>
            <option value="30">30 days every month</option>
          </select>
          <p className="text-xs text-muted-foreground">One unpaid day costs a month&apos;s pay divided by this number.</p>
        </div>
        <div className="sm:col-span-2"><Button size="sm" onClick={save} disabled={!form || !valid || busy}>{busy ? "Saving…" : "Save cycle"}</Button></div>
      </div>
    </section>
  );
}
