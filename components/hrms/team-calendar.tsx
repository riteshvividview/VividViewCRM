"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, MapPin, MessageSquare } from "@/components/shared/fa-icons";
import { DayMapDialog, fmtMinutes, fmtTime } from "./day-map";

type Kind = "present" | "late" | "half_day" | "wfh" | "paid_leave" | "unpaid_leave" | "half_leave" | "absent" | "weekend" | "holiday" | "not_in" | "upcoming" | "no_timings";
interface Cell { date: string; kind: Kind; late_by: number; leave: string | null; holiday: string | null; has_place: boolean; check_in: string | null; check_out: string | null; work_minutes: number | null; reason: boolean; excused: boolean }
interface Row {
  employee_id: string; name: string; code: string; designation: string | null; department: string | null; avatar_url: string | null; days: Cell[];
  totals: { present: number; late: number; wfh: number; leave: number; unpaid: number; absent: number; half_day: number; avg_minutes: number };
}

export const KINDS: Record<Kind, { label: string; cls: string }> = {
  present: { label: "Present", cls: "bg-emerald-100 text-emerald-800" },
  late: { label: "Late", cls: "bg-amber-100 text-amber-900 ring-2 ring-inset ring-amber-400" },
  half_day: { label: "Half day", cls: "bg-orange-200 text-orange-900" },
  wfh: { label: "Work from home", cls: "bg-violet-200 text-violet-900" },
  paid_leave: { label: "Paid leave", cls: "bg-cyan-500 text-white" },
  unpaid_leave: { label: "Unpaid leave", cls: "bg-stone-400 text-white" },
  half_leave: { label: "Half-day leave", cls: "bg-[linear-gradient(135deg,#06b6d4_50%,#d1fae5_50%)] text-gray-900" },
  absent: { label: "Absent / no attendance", cls: "bg-red-400 text-white" },
  weekend: { label: "Weekly off", cls: "bg-yellow-100 text-yellow-800" },
  holiday: { label: "Holiday", cls: "bg-lime-500 text-white" },
  not_in: { label: "Not in yet", cls: "bg-white text-gray-500 ring-1 ring-inset ring-gray-300" },
  upcoming: { label: "", cls: "text-gray-300" },
  no_timings: { label: "No timings", cls: "text-gray-300" },
};
const LEGEND: Kind[] = ["present", "late", "half_day", "wfh", "paid_leave", "half_leave", "unpaid_leave", "absent", "weekend", "holiday", "not_in"];
const WD = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const initials = (n: string) => n.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

function tip(r: Row, c: Cell) {
  const parts = [`${r.name} · ${new Date(c.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}`, KINDS[c.kind].label];
  if (c.check_in) parts.push(`In ${fmtTime(c.check_in)}${c.check_out ? ` · Out ${fmtTime(c.check_out)}` : " · no clock-out"}`);
  if (c.work_minutes) parts.push(`Worked ${fmtMinutes(c.work_minutes)}`);
  if (c.late_by) parts.push(`${fmtMinutes(c.late_by)} late`);
  if (c.leave) parts.push(c.leave);
  if (c.holiday) parts.push(c.holiday);
  if (c.reason) parts.push("They gave a reason");
  if (c.excused) parts.push("Excused");
  if (c.has_place) parts.push("Click to see the map");
  return parts.filter(Boolean).join("\n");
}

/** Month grid like Keka's team calendar: one row per person, one coloured day per column. Click a day to open it. */
export function TeamCalendar() {
  const [month, setMonth] = useState(thisMonth());
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<Kind | null>(null);
  const [open, setOpen] = useState<{ employee: string; date: string } | null>(null);

  useEffect(() => {
    setRows(null); setError(null);
    fetch(`/api/hrms/attendance/team-calendar?month=${month}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Could not load the calendar"); setRows(j.rows ?? []); })
      .catch((e) => setError((e as Error).message));
  }, [month]);

  const step = (n: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const [y, m] = month.split("-").map(Number);
  const dates = useMemo(() => Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`), [month, y, m]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const shown = (rows ?? []).filter((r) => !q || `${r.name} ${r.code} ${r.department ?? ""}`.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => !only || r.days.some((c) => c.kind === only));

  // How many people were each kind, per day: shown under the grid.
  const perDay = (k: Kind[]) => dates.map((d) => shown.filter((r) => r.days.find((c) => c.date === d && k.includes(c.kind))).length);
  const out = perDay(["paid_leave", "unpaid_leave", "absent"]);
  const late = perDay(["late"]);

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <h3 className="text-sm font-semibold">Team calendar</h3>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => step(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="w-28 text-center text-sm font-medium">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" })}</span>
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => step(1)} disabled={month >= thisMonth()}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person or team" className="ml-auto h-8 w-52" />
      </div>

      {error ? <p className="p-8 text-center text-sm text-red-600">{error}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-[190px] bg-card px-4 py-2 text-left font-medium text-gray-500">{rows ? `${shown.length} people` : ""}</th>
                {dates.map((d) => {
                  const wd = new Date(d + "T00:00:00Z").getUTCDay();
                  return <th key={d} className={cn("px-0.5 py-2 text-center font-medium", d === today ? "text-indigo-600" : "text-gray-500")}>{WD[wd]}</th>;
                })}
                <th className="px-2 py-2 text-center font-medium text-gray-500" title="Days present (WFH and half days included)">Pres.</th>
                <th className="px-2 py-2 text-center font-medium text-gray-500">Late</th>
                <th className="px-2 py-2 text-center font-medium text-gray-500">Leave</th>
                <th className="px-2 py-2 text-center font-medium text-gray-500" title="No attendance and no leave">Abs.</th>
                <th className="px-2 py-2 text-center font-medium text-gray-500" title="Average hours on days worked">Avg</th>
              </tr>
            </thead>
            <tbody>
              {!rows ? [...Array(6)].map((_, i) => (
                <tr key={i}><td className="sticky left-0 bg-card px-4 py-2"><div className="h-4 w-32 animate-pulse rounded bg-gray-100" /></td><td colSpan={dates.length + 5}><div className="mx-2 h-6 animate-pulse rounded bg-gray-50" /></td></tr>
              )) : shown.length === 0 ? (
                <tr><td colSpan={dates.length + 6} className="py-10 text-center text-gray-400">Nobody to show</td></tr>
              ) : shown.map((r) => (
                <tr key={r.employee_id} className="group">
                  <td className="sticky left-0 z-10 border-t bg-card px-4 py-1.5 group-hover:bg-gray-50">
                    <a href={`/dashboard/hrms/employees/${r.employee_id}?tab=attendance`} className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-semibold text-indigo-700">{initials(r.name)}</span>
                      <span className="min-w-0"><span className="block truncate font-medium text-gray-900 hover:underline">{r.name}</span><span className="block truncate text-[10px] text-gray-400">{r.department ?? r.designation ?? r.code}</span></span>
                    </a>
                  </td>
                  {dates.map((d) => {
                    const c = r.days.find((x) => x.date === d);
                    if (!c) return <td key={d} className="border-t px-0.5 py-1.5 text-center text-gray-200">·</td>;
                    const k = KINDS[c.kind];
                    const dim = only && c.kind !== only;
                    const clickable = !["upcoming", "no_timings"].includes(c.kind);
                    return (
                      <td key={d} className="border-t px-0.5 py-1.5 text-center group-hover:bg-gray-50">
                        <button type="button" disabled={!clickable} title={tip(r, c)} onClick={() => setOpen({ employee: r.employee_id, date: d })}
                          className={cn("relative mx-auto flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold transition", k.cls, dim && "opacity-20", clickable && "hover:scale-110", d === today && "outline outline-2 outline-offset-1 outline-indigo-400")}>
                          {Number(d.slice(8))}
                          {c.has_place && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white bg-indigo-500" />}
                          {c.reason && <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-white bg-amber-500" />}
                        </button>
                      </td>
                    );
                  })}
                  <td className="border-t px-2 text-center font-medium text-emerald-700">{r.totals.present}</td>
                  <td className={cn("border-t px-2 text-center", r.totals.late ? "font-medium text-amber-700" : "text-gray-300")}>{r.totals.late}</td>
                  <td className={cn("border-t px-2 text-center", r.totals.leave ? "text-cyan-700" : "text-gray-300")} title={r.totals.unpaid ? `${r.totals.unpaid} unpaid` : undefined}>{r.totals.leave}</td>
                  <td className={cn("border-t px-2 text-center", r.totals.absent ? "font-medium text-red-600" : "text-gray-300")}>{r.totals.absent}</td>
                  <td className="whitespace-nowrap border-t px-2 text-center text-gray-600">{r.totals.avg_minutes ? fmtMinutes(r.totals.avg_minutes) : "—"}</td>
                </tr>
              ))}
              {rows && shown.length > 0 && (
                <>
                  <tr><td className="sticky left-0 border-t bg-card px-4 py-1 text-[10px] text-gray-500">Out (leave or absent)</td>{out.map((n, i) => <td key={i} className={cn("border-t text-center text-[10px]", n ? "font-semibold text-red-600" : "text-gray-300")}>{n || ""}</td>)}<td colSpan={5} className="border-t" /></tr>
                  <tr><td className="sticky left-0 bg-card px-4 py-1 text-[10px] text-gray-500">Late</td>{late.map((n, i) => <td key={i} className={cn("text-center text-[10px]", n ? "font-semibold text-amber-700" : "text-gray-300")}>{n || ""}</td>)}<td colSpan={5} /></tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-[11px] text-gray-600">
        {LEGEND.map((k) => (
          <button key={k} type="button" onClick={() => setOnly(only === k ? null : k)} className={cn("flex items-center gap-1.5 rounded px-1 py-0.5", only === k && "bg-gray-100 font-medium")}>
            <span className={cn("h-3 w-3 rounded-full", KINDS[k].cls)} />{KINDS[k].label}
          </button>
        ))}
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-indigo-500" /><MapPin className="h-3 w-3 text-gray-400" />Has map points (from our app)</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" /><MessageSquare className="h-3 w-3 text-gray-400" />Gave a reason</span>
        <span className="text-gray-400">Click a colour to show only those days. Click a day to open it.</span>
      </div>
      {open && <DayMapDialog employeeId={open.employee} date={open.date} onClose={() => setOpen(null)} />}
    </div>
  );
}
