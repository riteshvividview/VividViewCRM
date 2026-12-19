"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const PARTS = [
  { key: "departments", label: "Departments" },
  { key: "employees", label: "Employees and managers" },
  { key: "leave_types", label: "Leave types" },
  { key: "balances", label: "Leave balances (this year)" },
  { key: "holidays", label: "Holidays" },
  { key: "leaves", label: "Leave history" },
  { key: "attendance", label: "Attendance" },
  { key: "history", label: "Education, past jobs and exits" },
  { key: "salaries", label: "Salaries (CTC and basic)" },
  { key: "bank", label: "Bank details, UAN and PAN" },
  { key: "payslips", label: "Past payslips (every processed pay cycle)" },
  { key: "expenses", label: "Expense claims" },
];
// Keka keeps leave history back to 2024; one part per request keeps each call short.
const ORDER = PARTS.map((p) => p.key);

type Run = { id: string; started_at: string; status: string; counts: Record<string, { added: number; updated: number; skipped: number }>; problems: string[] | null };

/** HRMS settings card: copy data from Keka. Only reads from Keka. */
export function KekaImport() {
  const [info, setInfo] = useState<{ connected: boolean; people: number; error: string | null; runs: Run[] } | null>(null);
  const [parts, setParts] = useState<string[]>(PARTS.map((p) => p.key));
  const [former, setFormer] = useState(true);
  const year = new Date().getFullYear();
  const [from, setFrom] = useState("2024-01-01");
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => fetch("/api/hrms/keka").then(async (r) => { const j = await r.json(); if (r.ok) setInfo(j); else toast.error(j.error ?? "Could not check Keka"); });
  useEffect(() => { load(); }, []);

  async function run() {
    if (!confirm("Copy the chosen data from Keka into HRMS? Keka itself is not changed. Running it again updates the same records.")) return;
    let problems = 0;
    for (const part of ORDER.filter((k) => parts.includes(k))) {
      setBusy(PARTS.find((p) => p.key === part)?.label ?? part);
      // Leave history goes one year per request so no request runs too long.
      const ranges: [string, string][] = [];
      if (part === "leaves") for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
        ranges.push([y === Number(from.slice(0, 4)) ? from : `${y}-01-01`, y === Number(to.slice(0, 4)) ? to : `${y}-12-31`]);
      else ranges.push([from, to]);
      for (const [a, b] of ranges) {
        const res = await fetch("/api/hrms/keka", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ parts: [part], include_former: former, from: a, to: b }) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) { toast.error(`${part}: ${j.error ?? "failed"}`); setBusy(null); load(); return; }
        problems += j.problems?.length ?? 0;
      }
      await load();
    }
    setBusy(null);
    toast.success(problems ? "Import finished with some problems" : "Import finished");
  }

  const last = info?.runs[0];
  // Each part runs on its own, so show the newest result of every part.
  const latest: Record<string, { added: number; updated: number; skipped: number }> = {};
  for (const r of [...(info?.runs ?? [])].reverse()) for (const [k, v] of Object.entries(r.counts ?? {})) if (v && typeof v === "object" && "added" in v) latest[k] = v;
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${info?.connected ? "bg-emerald-500" : info ? "bg-red-500" : "bg-muted"}`} />
        <p className="text-sm font-medium">{!info ? "Checking Keka..." : info.connected ? `Connected to Keka, ${info.people} people` : `Not connected: ${info.error}`}</p>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {PARTS.map((p) => (
          <label key={p.key} className="flex min-h-0 items-center gap-2 text-sm">
            <input type="checkbox" className="min-h-0" checked={parts.includes(p.key)} onChange={(e) => setParts((s) => (e.target.checked ? [...s, p.key] : s.filter((x) => x !== p.key)))} />
            {p.label}
          </label>
        ))}
      </div>
      <label className="mt-3 flex min-h-0 items-center gap-2 text-sm">
        <input type="checkbox" className="min-h-0" checked={former} onChange={(e) => setFormer(e.target.checked)} />
        Also bring former employees as past records (no login)
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Leave and attendance from</span>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-md border bg-background px-2 py-1" />
        <span className="text-muted-foreground">to</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-md border bg-background px-2 py-1" />
      </div>
      <Button className="mt-4" size="sm" disabled={!info?.connected || !!busy || !parts.length} onClick={run}>
        {busy ? `Importing ${busy.toLowerCase()}...` : "Import from Keka"}
      </Button>

      {last && (
        <div className="mt-4 border-t pt-3 text-xs">
          <p className="font-medium">Last import: {new Date(last.started_at).toLocaleString("en-IN")} ({last.status.replace(/_/g, " ")})</p>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {Object.entries(latest).map(([k, v]) => (
              <li key={k}>{PARTS.find((p) => p.key === k)?.label ?? k.replace(/_/g, " ")}: {v.added} added, {v.updated} updated, {v.skipped} skipped</li>
            ))}
          </ul>
          {!!last.problems?.length && <ul className="mt-1 space-y-0.5 text-red-600">{last.problems.slice(0, 5).map((p, i) => <li key={i}>{p}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}
