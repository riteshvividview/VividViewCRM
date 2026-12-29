"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { punchSource, sourceLabel } from "@/lib/hrms/punch-source";
import { AttendanceFix } from "@/components/hrms/attendance-fix";
import { MessageSquare } from "@/components/shared/fa-icons";
import { DayMapButton, fmtMinutes, fmtTime } from "./day-map";
import { KINDS } from "./team-calendar";

type Loc = { latitude?: number | null; address?: string | null; place?: string | null; zone?: string | null; request?: string | null } | null;
interface Day {
  date: string; kind: keyof typeof KINDS; status: string | null; record_id: string | null;
  check_in: string | null; check_out: string | null; check_in_source: string | null; check_out_source: string | null; source: string | null;
  check_in_location: Loc; check_out_location: Loc; work_minutes: number | null; late_by: number; wfh_request: boolean;
  shift: { code: string | null; start: string | null; end: string | null } | null;
  leave: { name: string; paid: boolean; half: boolean } | null; holiday: string | null; staff_reason: string | null; excused: boolean; regularized: boolean;
  pings: number; ping_errors: number; has_place: boolean;
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const place = (l: Loc) => (!l ? null : l.zone === "office" ? "Office" : l.place || l.address || (typeof l.latitude === "number" ? "Location recorded" : null));
const mins = (t: string | null | undefined) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const istMins = (ts: string) => { const [h, m] = new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).split(":").map(Number); return h * 60 + m; };

/** A bar for the day from 7 am to 11 pm: the shift in grey, time worked in colour. */
function DayBar({ d }: { d: Day }) {
  const S = 7 * 60, E = 23 * 60, pct = (m: number) => `${Math.min(100, Math.max(0, ((m - S) / (E - S)) * 100))}%`;
  const ss = mins(d.shift?.start), se = mins(d.shift?.end);
  const a = d.check_in ? istMins(d.check_in) : null;
  const b = d.check_out ? istMins(d.check_out) : d.check_in && d.date === today() ? istMins(new Date().toISOString()) : null;
  return (
    <div className="relative h-2 w-40 rounded-full bg-gray-100">
      {ss != null && se != null && se > ss && <div className="absolute inset-y-0 rounded-full bg-gray-200" style={{ left: pct(ss), width: `calc(${pct(se)} - ${pct(ss)})` }} />}
      {a != null && b != null && b > a && <div className={cn("absolute inset-y-0 rounded-full", d.wfh_request ? "bg-violet-400" : d.late_by ? "bg-amber-400" : "bg-teal-500")} style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />}
      {a != null && b == null && <div className="absolute -top-0.5 h-3 w-1 rounded bg-red-500" style={{ left: pct(a) }} title="No clock-out" />}
    </div>
  );
}

const RANGES = (() => {
  const t = today(), out: { key: string; label: string; from: string; to: string }[] = [];
  const back = new Date(t + "T00:00:00Z"); back.setUTCDate(back.getUTCDate() - 29);
  out.push({ key: "30", label: "30 days", from: back.toISOString().slice(0, 10), to: t });
  const [y, m] = t.split("-").map(Number);
  for (let i = 1; i <= 6; i++) {
    const s = new Date(Date.UTC(y, m - 1 - i, 1)), e = new Date(Date.UTC(y, m - i, 0));
    out.push({ key: s.toISOString().slice(0, 7), label: s.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }).toUpperCase(), from: s.toISOString().slice(0, 10), to: e.toISOString().slice(0, 10) });
  }
  return out;
})();

/** The profile's attendance log, like Keka's: every day with punches, places, arrival, and the map. */
export function AttendanceLog({ employeeId, canEdit }: { employeeId: string; canEdit: boolean }) {
  const [range, setRange] = useState(RANGES[0]);
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    fetch(`/api/hrms/attendance/log?employee_id=${employeeId}&from=${range.from}&to=${range.to}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Could not load the log"); setDays(j.days ?? []); })
      .catch((e) => setError((e as Error).message));
  }, [employeeId, range]);
  useEffect(() => { setDays(null); load(); }, [load]);

  const work = (days ?? []).filter((d) => ["present", "late", "wfh", "half_day", "half_leave"].includes(d.kind));
  const timed = work.filter((d) => d.work_minutes);
  const stats = [
    { k: "Avg hours / day", v: timed.length ? fmtMinutes(Math.round(timed.reduce((s, d) => s + (d.work_minutes ?? 0), 0) / timed.length)) : "—" },
    { k: "On-time arrival", v: work.length ? `${Math.round((work.filter((d) => !d.late_by).length / work.length) * 100)}%` : "—" },
    { k: "Days present", v: String(work.length) },
    { k: "Late days", v: String(work.filter((d) => d.late_by).length), warn: work.some((d) => d.late_by) },
    { k: "Leave", v: String((days ?? []).filter((d) => d.kind === "paid_leave" || d.kind === "unpaid_leave").length) },
    { k: "No attendance", v: String((days ?? []).filter((d) => d.kind === "absent").length), warn: (days ?? []).some((d) => d.kind === "absent") },
    { k: "No clock-out", v: String(work.filter((d) => d.check_in && !d.check_out && d.date < today()).length), warn: work.some((d) => d.check_in && !d.check_out && d.date < today()) },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {stats.map((s) => (
          <div key={s.k} className="rounded-xl border bg-white px-3 py-2">
            <p className="text-[10px] uppercase tracking-wide text-gray-400">{s.k}</p>
            <p className={cn("text-lg font-semibold", s.warn ? "text-amber-700" : "text-gray-900")}>{days ? s.v : "—"}</p>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
          <p className="text-sm font-semibold">Attendance log</p>
          <div className="flex flex-wrap overflow-hidden rounded-lg border text-xs">
            {RANGES.map((r) => (
              <button key={r.key} type="button" onClick={() => setRange(r)} className={cn("px-3 py-1.5", range.key === r.key ? "bg-indigo-600 font-medium text-white" : "text-indigo-700 hover:bg-indigo-50")}>{r.label}</button>
            ))}
          </div>
        </div>
        {error ? <p className="p-8 text-center text-sm text-red-600">{error}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500">
                <tr><th className="px-4 py-2.5">Date</th><th className="hidden px-4 py-2.5 lg:table-cell">Day</th><th className="px-4 py-2.5">In</th><th className="px-4 py-2.5">Out</th><th className="hidden px-4 py-2.5 md:table-cell">Hours</th><th className="px-4 py-2.5">Arrival</th><th className="px-4 py-2.5 text-right">Log</th></tr>
              </thead>
              <tbody>
                {!days ? [...Array(8)].map((_, i) => <tr key={i} className="border-t"><td colSpan={7} className="px-4 py-3"><div className="h-4 animate-pulse rounded bg-gray-100" /></td></tr>) : days.map((d) => {
                  const k = KINDS[d.kind];
                  const quiet = ["weekend", "holiday", "paid_leave", "unpaid_leave", "absent", "upcoming", "no_timings"].includes(d.kind) && !d.check_in;
                  const label = new Date(d.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
                  return (
                    <tr key={d.date} className={cn("border-t align-top", d.kind === "weekend" && "bg-yellow-50/40", d.kind === "holiday" && "bg-lime-50/60", d.kind === "absent" && "bg-red-50/40")}>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span className="font-medium text-gray-800">{label}</span>
                        {d.kind !== "present" && d.kind !== "upcoming" && <span className={cn("ml-2 rounded px-1.5 py-0.5 text-[10px] font-medium", k.cls)}>{d.kind === "weekend" ? "W-OFF" : d.kind === "holiday" ? "HOLIDAY" : k.label}</span>}
                        {d.regularized && <span className="ml-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] text-sky-700">Corrected</span>}
                        {d.excused && <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">Excused</span>}
                      </td>
                      {quiet ? (
                        <td colSpan={5} className="px-4 py-2.5 text-center text-xs text-gray-500">
                          {d.kind === "weekend" ? "Weekly off" : d.kind === "holiday" ? d.holiday ?? "Holiday" : d.leave ? `${d.leave.name}${d.leave.paid ? "" : " (unpaid)"}` : d.kind === "absent" ? "No time entries logged" : ""}
                        </td>
                      ) : (
                        <>
                          <td className="hidden px-4 py-3 lg:table-cell"><DayBar d={d} /></td>
                          <td className="px-4 py-2.5">
                            <span className="whitespace-nowrap text-gray-800">{fmtTime(d.check_in)}</span>
                            {d.check_in && <Tag t={d.wfh_request ? "WFH request" : sourceLabel(punchSource(d, "in"))} />}
                            {place(d.check_in_location) && !d.wfh_request && <p className="max-w-[200px] truncate text-[11px] text-gray-500" title={d.check_in_location?.address ?? ""}>{place(d.check_in_location)}</p>}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="whitespace-nowrap text-gray-800">{d.check_out ? fmtTime(d.check_out) : d.check_in ? <span className="text-xs text-red-600">{d.date === today() ? "Still in" : "Missing"}</span> : "—"}</span>
                            {d.check_out && <Tag t={d.wfh_request ? "WFH request" : sourceLabel(punchSource(d, "out"))} />}
                            {place(d.check_out_location) && !d.wfh_request && <p className="max-w-[200px] truncate text-[11px] text-gray-500" title={d.check_out_location?.address ?? ""}>{place(d.check_out_location)}</p>}
                          </td>
                          <td className="hidden px-4 py-2.5 text-gray-700 md:table-cell">{fmtMinutes(d.work_minutes)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                            {!d.check_in ? "—" : d.wfh_request ? <span className="text-violet-700">WFH</span> : d.late_by ? <span className="text-amber-700">{fmtMinutes(d.late_by)} late</span> : <span className="text-emerald-700">On time</span>}
                            {d.leave && <p className="text-[11px] text-cyan-700">{d.leave.name}</p>}
                          </td>
                        </>
                      )}
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {d.staff_reason && <span title={`Their reason: ${d.staff_reason}`} className="text-amber-600"><MessageSquare className="h-3.5 w-3.5" /></span>}
                          {d.pings > 0 && <span className={cn("text-[10px]", d.ping_errors ? "text-red-600" : "text-gray-400")} title={`${d.pings} location checks${d.ping_errors ? `, ${d.ping_errors} failed` : ""}`}>{d.pings}×</span>}
                          {(d.has_place || d.check_in) && <DayMapButton employeeId={employeeId} date={d.date} />}
                          {canEdit && d.kind !== "upcoming" && <AttendanceFix key={d.date} employee={employeeId} date={d.date} refresh={load} label="Edit" />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Tag({ t }: { t: string }) {
  return t ? <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">{t}</span> : null;
}
