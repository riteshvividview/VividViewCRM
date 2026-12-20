"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AUTO_DEDUCTION } from "@/lib/hrms/leave-rules";
import { createClient } from "@/lib/supabase/client";

const PAGE = 50;
type Row = {
  id: string; from_date: string; days_count: number; reason: string | null;
  hr_employees: { employee_code: string; full_name: string | null; profiles: { full_name: string | null } | null } | null;
};
const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/** History only: the unpaid days Keka deducted by itself. They are not requests and don't change salary here. */
export function KekaDeductions() {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const more = useCallback(async (from: number) => {
    setBusy(true);
    const { data, count, error } = await createClient().from("hr_leave_applications")
      .select("id, from_date, days_count, reason, hr_employees!employee_id(employee_code, full_name, profiles(full_name))", { count: "exact" })
      .ilike("reason", `${AUTO_DEDUCTION}%`).order("from_date", { ascending: false }).order("id").range(from, from + PAGE - 1);
    setBusy(false);
    setFailed(!!error);
    if (error) return;
    setTotal(count ?? 0);
    setRows((r) => (from ? [...r, ...((data ?? []) as unknown as Row[])] : ((data ?? []) as unknown as Row[])));
  }, []);
  useEffect(() => { more(0); }, [more]);

  if (failed) return <p className="py-10 text-center text-sm text-muted-foreground">The list could not be loaded. <button className="text-primary hover:underline" onClick={() => more(rows.length)}>Try again</button></p>;
  if (total === null) return <div className="h-40 animate-pulse rounded-xl bg-muted" />;
  if (!total) return <p className="py-10 text-center text-sm text-muted-foreground">No deductions came from Keka</p>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Unpaid days Keka deducted by itself, kept as history. Salary in this app is calculated from attendance, not from this list.</p>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-4 py-2.5 font-medium">Employee</th><th className="px-4 py-2.5 font-medium">Date</th><th className="px-4 py-2.5 text-right font-medium">Days</th><th className="px-4 py-2.5 font-medium">Why</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="px-4 py-2.5"><p className="font-medium">{r.hr_employees?.profiles?.full_name ?? r.hr_employees?.full_name ?? "Unknown"}</p><p className="text-xs text-muted-foreground">{r.hr_employees?.employee_code}</p></td>
                <td className="whitespace-nowrap px-4 py-2.5">{fmt(r.from_date)}</td>
                <td className="px-4 py-2.5 text-right">{r.days_count}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{/no attendance/i.test(r.reason ?? "") ? "No attendance logged" : /minimum/i.test(r.reason ?? "") ? "Not enough hours" : r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{rows.length} of {total}</span>
        {rows.length < total && <Button size="sm" variant="outline" disabled={busy} onClick={() => more(rows.length)}>{busy ? "Loading" : "Show more"}</Button>}
      </div>
    </div>
  );
}
