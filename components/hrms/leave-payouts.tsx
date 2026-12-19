"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { fmtINR } from "@/components/hrms/resource-manager";
import { toast } from "sonner";

interface Due { employee_id: string; leave_type_id: string; year: number; name: string; leave: string; why: "year_end" | "leaving"; days: number; amount: number }
interface Payout {
  id: string; year: number; days: number; amount: number; status: string; hr_leave_types: { name: string } | null;
  hr_employees: { employee_code: string; full_name: string | null; profiles: { full_name: string } | null } | null;
}

/** Unused Paid Leave that should be paid with the salary. Shown only when there is something to pay. */
export function LeavePayouts() {
  const [data, setData] = useState<{ due: Due[]; payouts: Payout[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetch("/api/hrms/leaves/payouts").then(async (r) => { if (r.ok) setData(await r.json()); }), []);
  useEffect(() => { load(); }, [load]);

  async function call(init: RequestInit, done: string, query = "") {
    setBusy(true);
    const res = await fetch(`/api/hrms/leaves/payouts${query}`, { headers: { "Content-Type": "application/json" }, ...init });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) toast.success(done); else toast.error(j.error ?? "Could not save");
    load();
  }
  const add = (items: Due[]) => call({ method: "POST", body: JSON.stringify({ items }) }, "Added to the next salary");

  const waiting = data?.payouts.filter((p) => p.status === "pending") ?? [];
  if (!data || (!data.due.length && !waiting.length)) return null;
  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Unused leave to pay out</h2>
          <p className="text-xs text-muted-foreground">One day is worth the monthly salary divided by 30. It is paid with the next payroll run.</p>
        </div>
        {data.due.length > 1 && (
          <Button size="sm" disabled={busy}
            onClick={() => window.confirm(`Add the unused leave of ${data.due.length} people to the next salary?`) && add(data.due)}>
            Add all to the next salary
          </Button>
        )}
      </div>
      <ul className="divide-y text-sm">
        {data.due.map((d) => (
          <li key={d.employee_id + d.leave_type_id + d.year} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{d.name}</span>{" "}
              <span className="text-muted-foreground">{d.days} {d.leave}, {d.why === "leaving" ? "leaving" : `left from ${d.year}`}</span>
            </span>
            <span className="tabular-nums">{fmtINR(d.amount)}</span>
            <Button size="sm" variant="outline" className="h-8 min-h-0" disabled={busy} onClick={() => add([d])}>Add</Button>
          </li>
        ))}
        {waiting.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{p.hr_employees?.profiles?.full_name ?? p.hr_employees?.full_name ?? p.hr_employees?.employee_code}</span>{" "}
              <span className="text-muted-foreground">{Number(p.days)} {p.hr_leave_types?.name} from {p.year}, in the next salary</span>
            </span>
            <span className="tabular-nums">{fmtINR(p.amount)}</span>
            <Button size="sm" variant="ghost" className="h-8 min-h-0" disabled={busy} onClick={() => call({ method: "DELETE" }, "Taken back", `?id=${p.id}`)}>Take back</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
