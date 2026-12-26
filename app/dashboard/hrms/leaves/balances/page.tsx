"use client";

import { SortSelect } from "@/components/shared/sort-select";
import { sortPeople, type SortKey } from "@/lib/sort-people";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Search } from "@/components/shared/fa-icons";
import { HRGuard } from "@/components/hrms/hr-guard";
import { LeavePayouts } from "@/components/hrms/leave-payouts";
import { LeaveNav } from "@/components/hrms/leave-nav";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

interface Balance { employee_id: string; leave_type_id: string; name: string; code: string; total: number; earned: number; carried: number; used: number; pending: number; available: number }
interface Emp { id: string; full_name: string | null; employee_code: string; hr_departments: { name: string } | null; profiles: { full_name: string } | null }

/** Everyone's leave at a glance: what is left of each type this year. */
function Balances() {
  const [data, setData] = useState<{ year: number; balances: Balance[]; employees: Emp[] } | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("id_asc");

  useEffect(() => {
    fetch("/api/hrms/leaves/balances?all=1").then(async (r) => {
      const j = await r.json();
      if (r.ok) setData(j);
      else { toast.error(j.error ?? "Could not load balances"); setData({ year: new Date().getFullYear(), balances: [], employees: [] }); }
    });
  }, []);

  const types = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of data?.balances ?? []) m.set(b.leave_type_id, b.name);
    return [...m.entries()];
  }, [data]);
  const find = useMemo(() => new Map((data?.balances ?? []).map((b) => [b.employee_id + b.leave_type_id, b])), [data]);

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  const q = search.trim().toLowerCase();
  const people = sortPeople(data.employees.filter((e) => !q || `${e.profiles?.full_name ?? e.full_name} ${e.employee_code} ${e.hr_departments?.name}`.toLowerCase().includes(q)), sort, { code: (e) => e.employee_code, name: (e) => e.profiles?.full_name ?? e.full_name });

  return (
    <div className="space-y-4">
      <PageHeader title={`Leave balances ${data.year}`} subtitle="Days that can be taken now, and how many were used. Click a person to change their leave policy."
        actions={<div className="flex items-center gap-2"><SortSelect value={sort} onChange={setSort} keys={["id_asc", "id_desc", "name_asc", "name_desc"]} className="w-[170px] h-9" /><div className="relative w-64"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people" className="h-9 pl-8" /></div></div>} />
      <LeavePayouts />
      {!types.length ? (
        <div className="rounded-xl border border-dashed py-14 text-center">
          <p className="text-sm text-muted-foreground">Add your leave types first. Everyone then gets their days automatically.</p>
          <Button size="sm" className="mt-4" asChild><Link href="/dashboard/hrms/leaves/types">Add leave types</Link></Button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead><tr className="border-b bg-muted/40 text-xs text-muted-foreground">
              <th className="px-4 py-2.5 text-left font-medium">Employee</th>
              {types.map(([id, name]) => <th key={id} className="px-4 py-2.5 text-right font-medium">{name}</th>)}
            </tr></thead>
            <tbody>
              {people.map((e) => (
                <tr key={e.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-2.5">
                    <Link href={`/dashboard/hrms/employees/${e.id}?tab=policy`} className="font-medium hover:text-primary hover:underline">{e.profiles?.full_name ?? e.full_name ?? e.employee_code}</Link>
                    <p className="text-xs text-muted-foreground">{e.hr_departments?.name ?? e.employee_code}</p>
                  </td>
                  {types.map(([id]) => {
                    const b = find.get(e.id + id);
                    return (
                      <td key={id} className="px-4 py-2.5 text-right tabular-nums">
                        {b ? <><span className="font-semibold">{b.available}</span><span className="text-muted-foreground"> of {b.earned + b.carried}</span>
                          <p className="text-xs text-muted-foreground">{b.used} used{b.pending > 0 ? `, ${b.pending} waiting` : ""}</p></> : <span className="text-muted-foreground">None</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {!people.length && <tr><td colSpan={types.length + 1} className="py-10 text-center text-muted-foreground">No one found.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function LeaveBalancesPage() {
  return <HRGuard><LeaveNav /><Balances /></HRGuard>;
}
