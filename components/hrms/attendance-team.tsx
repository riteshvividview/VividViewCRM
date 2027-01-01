"use client";

import { useHrmsLive } from "@/components/hrms/hrms-live";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SortSelect } from "@/components/shared/sort-select";
import { sortPeople, type SortKey } from "@/lib/sort-people";
import { AttendanceFix } from "@/components/hrms/attendance-fix";
import { LocationChecksReport } from "@/components/hrms/location-checks-report";
import { DayMapButton } from "@/components/hrms/day-map";
import { TeamCalendar } from "@/components/hrms/team-calendar";
import { punchSource, sourceLabel, type PunchSource } from "@/lib/hrms/punch-source";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { cn } from "@/lib/utils";
import {
  AlertCircle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, Coffee, Home, Loader2, MapPin, MessageSquare, PartyPopper, RefreshCw, UserRound, XCircle,
} from "@/components/shared/fa-icons";

type Place = { latitude?: number | null; longitude?: number | null; address?: string | null; place?: string | null; zone?: string | null; captured_at?: string | null; source?: string | null; request?: string | null } | null;
export type TeamRow = {
  id: string; record_id: string | null; employee_id: string; date: string; status: string;
  check_in: string | null; check_out: string | null; source?: string | null; check_in_source?: string | null; check_out_source?: string | null;
  check_in_location: Place; check_out_location: Place;
  work_minutes: number | null; late_minutes: number | null; early_leave_reason?: string | null; work_mode: string | null;
  staff_reason: string | null; staff_reason_at: string | null; reason_seen: boolean; excused: boolean; excused_from: string | null; excuse_reason?: string | null;
  leave_name: string | null; holiday: string | null; hr_shifts: { code: string | null } | null;
  late_by?: number; wfh_request?: boolean; remote?: boolean; wfh?: boolean;
  hr_employees: { employee_code: string; designation: string | null; full_name?: string | null; profiles: { full_name?: string; avatar_url?: string | null } | null };
};

const STATUS: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  present: { label: "Present", icon: <CheckCircle2 className="h-3.5 w-3.5" />, color: "text-green-600 bg-green-50" },
  late: { label: "Late", icon: <AlertCircle className="h-3.5 w-3.5" />, color: "text-yellow-600 bg-yellow-50" },
  half_day: { label: "Half Day", icon: <AlertCircle className="h-3.5 w-3.5" />, color: "text-orange-600 bg-orange-50" },
  work_from_home: { label: "WFH", icon: <Home className="h-3.5 w-3.5" />, color: "text-purple-600 bg-purple-50" },
  on_leave: { label: "On Leave", icon: <Clock className="h-3.5 w-3.5" />, color: "text-blue-600 bg-blue-50" },
  holiday: { label: "Holiday", icon: <PartyPopper className="h-3.5 w-3.5" />, color: "text-pink-600 bg-pink-50" },
  weekend: { label: "Day off", icon: <Coffee className="h-3.5 w-3.5" />, color: "text-gray-500 bg-gray-100" },
  not_in: { label: "Not in yet", icon: <Clock className="h-3.5 w-3.5" />, color: "text-slate-600 bg-slate-100" },
  upcoming: { label: "—", icon: null, color: "text-gray-400 bg-gray-50" },
  absent: { label: "Absent", icon: <XCircle className="h-3.5 w-3.5" />, color: "text-red-600 bg-red-50" },
};
const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const fmtTime = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
const fmtMinutes = (m: number | null) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : "—");
const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const nameOf = (r: TeamRow) => r.hr_employees?.profiles?.full_name || r.hr_employees?.full_name || "—";
const initials = (n: string) => n.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/** Keka filled in the shift times for an approved work-from-home request: not a real clock-in. */
function WfhTag() {
  return <span className="ml-1.5 inline-block rounded bg-purple-50 px-1.5 py-0.5 text-[10px] font-medium text-purple-700" title="Approved work-from-home request in Keka. These are the shift times, not real punches.">WFH request</span>;
}

function SourceTag({ s }: { s: PunchSource | null }) {
  if (!s) return null;
  const tone = s === "scanner" ? "bg-violet-50 text-violet-700" : s === "web" || s === "mobile" ? "bg-sky-50 text-sky-700" : s === "manual" ? "bg-amber-50 text-amber-700" : "bg-gray-100 text-gray-600";
  return <span className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`}>{sourceLabel(s)}</span>;
}

/** Where a punch was made, and when: Office, an address, or the Keka place name. */
export function placeLabel(l: Place): string | null {
  if (!l) return null;
  if (l.zone === "office") return "Office";
  return l.place && l.address && !l.address.startsWith(l.place) ? `${l.place} · ${l.address}` : l.address || l.place || (typeof l.latitude === "number" ? "Location recorded" : null);
}
function PlaceLine({ l }: { l: Place }) {
  const label = placeLabel(l);
  if (!label) return null;
  const map = typeof l?.latitude === "number" && typeof l?.longitude === "number" ? `https://www.google.com/maps?q=${l.latitude},${l.longitude}` : null;
  return (
    <p className="mt-0.5 flex max-w-full items-start gap-1 text-[11px] text-gray-500" title={label}>
      <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-gray-400" />
      <span className="truncate">
        {map ? <a href={map} target="_blank" rel="noreferrer" className="underline decoration-dotted">{label}</a> : label}
        {l?.captured_at ? <span className="text-gray-400"> · {fmtTime(l.captured_at)}</span> : null}
      </span>
    </p>
  );
}

function useTeam(date: string) {
  const [rows, setRows] = useState<TeamRow[] | null>(null);
  const load = useCallback(async () => {
    const res = await fetch(`/api/hrms/attendance/team?date=${date}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? "Could not load attendance"); setRows([]); return; }
    setRows(json.rows ?? []);
  }, [date]);
  useEffect(() => { setRows(null); load(); }, [load]);
  useHrmsLive(load); // punches, reasons and excuses show up live
  return { rows, reload: load };
}

async function act(id: string, action: "seen" | "excuse" | "unexcuse", reason?: string) {
  const res = await fetch("/api/hrms/attendance/reason", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, reason }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Could not update");
}

type ExcuseTarget = { id: string; name: string; date: string; status: string; suggested: string };

/** Excusing a late or half day needs a reason, kept for payroll. */
function ExcuseDialog({ target, close, done }: { target: ExcuseTarget | null; close: () => void; done: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setReason(target?.suggested ?? ""); }, [target]);
  async function save() {
    if (!target) return;
    setBusy(true);
    try { await act(target.id, "excuse", reason.trim()); toast.success("Excused. They are not told."); close(); done(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Excuse {target?.status === "half_day" ? "half day" : target?.status === "absent" ? "absent day" : "late"} · {target?.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{target ? fmtDay(target.date) : ""} becomes Present. They are not told. The reason shows in payroll review.</p>
        <label className="text-sm">Reason for the excuse
          <textarea className="mt-1 block w-full rounded-md border bg-background px-2 py-2 text-sm" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: client meeting in the morning" autoFocus />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>Back</Button>
          <Button onClick={save} disabled={busy || reason.trim().length < 3}>Excuse</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Excuse all": one reason for everyone who had a half day (or was late) that day, e.g. the CEO let everyone leave early. */
function ExcuseAllDialog({ open, rows, date, focus, close, done }: { open: boolean; rows: TeamRow[]; date: string; focus: { label: string; ids: Set<string> } | null; close: () => void; done: () => void }) {
  const people = rows.filter((r) => r.record_id && !r.excused && excusable(r));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    // With a block picked (e.g. On time), only the people in it are ticked. Otherwise half days are ticked.
    setPicked(new Set(people.filter((r) => (focus ? focus.ids.has(r.id) : r.status !== "late")).map((r) => r.record_id!)));
    setReason("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function save() {
    setBusy(true);
    try {
      const res = await fetch("/api/hrms/attendance/reason", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "excuse_all", date, ids: [...picked], reason: reason.trim() }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Could not excuse");
      toast.success(`Excused ${j.excused} ${j.excused === 1 ? "person" : "people"}. They are not told.${j.skipped ? ` ${j.skipped} skipped (already excused or payroll closed).` : ""}`);
      close(); done();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Excuse all · {fmtDay(date)}</DialogTitle></DialogHeader>
        {focus && <p className="rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-700">Ticked: people in {focus.label.toLowerCase()} only. Tick others if needed.</p>}
        <p className="text-sm text-muted-foreground">Everyone ticked becomes Present with this reason, the same as pressing Excuse on each row. They are not told. The reason shows in payroll review.</p>
        {people.length === 0 ? (
          <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500">No half days or late days to excuse on this day.</p>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{picked.size} of {people.length} picked</span>
              <span className="flex gap-3">
                <button type="button" className="h-auto min-h-0 underline" onClick={() => setPicked(new Set(people.map((r) => r.record_id!)))}>Pick all</button>
                <button type="button" className="h-auto min-h-0 underline" onClick={() => setPicked(new Set())}>Clear</button>
              </span>
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border p-2">
              {people.map((r) => (
                <label key={r.record_id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-gray-50">
                  <input type="checkbox" className="h-4 w-4" checked={picked.has(r.record_id!)} onChange={() => toggle(r.record_id!)} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{nameOf(r)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{fmtTime(r.check_in)} – {fmtTime(r.check_out)}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS[r.status]?.color)}>{STATUS[r.status]?.label}</span>
                </label>
              ))}
            </div>
          </>
        )}
        <label className="text-sm">Reason for everyone
          <textarea className="mt-1 block w-full rounded-md border bg-background px-2 py-2 text-sm" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: New Year, Ritesh allowed everyone to leave early" />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>Back</Button>
          <Button onClick={save} disabled={busy || !picked.size || reason.trim().length < 3}>Excuse {picked.size || ""}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Column widths of the CEO's Team table on a computer, in percent. Dragging a header edge changes them. */
const COLS = ["employee", "in", "out", "hours", "status", "actions"] as const;
const DEFAULT_WIDTHS = [21, 19, 19, 9, 14, 18];
const WIDTHS_KEY = "vivi-team-columns-v2";
const MIN_W = 6;
function useColumnWidths(count: number) {
  const base = DEFAULT_WIDTHS.slice(0, count);
  const scale = 100 / base.reduce((a, b) => a + b, 0);
  const fallback = base.map((w) => w * scale);
  const [widths, setWidths] = useState<number[]>(fallback);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`${WIDTHS_KEY}:${count}`) ?? "null");
      if (Array.isArray(saved) && saved.length === count && saved.every((n) => typeof n === "number")) setWidths(saved);
    } catch { /* keep the defaults */ }
  }, [count]);
  const save = (w: number[]) => { setWidths(w); try { localStorage.setItem(`${WIDTHS_KEY}:${count}`, JSON.stringify(w)); } catch { /* ignore */ } };
  const reset = () => { save(fallback); };
  return { widths, save, reset };
}
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/** Reasons staff gave for a late or half day that the CEO hasn't looked at. */
function ReasonsWaiting({ onChange, onExcuse }: { onChange: () => void; onExcuse: (t: ExcuseTarget, after: () => void) => void }) {
  const [items, setItems] = useState<{ id: string; date: string; status: string; check_in: string | null; check_out?: string | null; staff_reason: string; excused_at: string | null; hr_employees: TeamRow["hr_employees"] }[]>([]);
  const load = useCallback(() => {
    fetch("/api/hrms/attendance/reason", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((j) => setItems(j.items ?? [])).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  useHrmsLive(load);
  if (!items.length) return null;
  async function run(id: string, action: "seen") {
    try { await act(id, action); toast.success("Marked as seen"); load(); onChange(); }
    catch (e) { toast.error((e as Error).message); }
  }
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-900"><MessageSquare className="h-4 w-4" />Reasons from staff ({items.length})</p>
      <div className="space-y-2">
        {items.map((r) => (
          <div key={r.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-white p-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{r.hr_employees?.profiles?.full_name || r.hr_employees?.full_name} <span className="font-normal text-gray-500">· {fmtDay(r.date)} · {r.excused_at ? "Excused" : !r.check_out ? "No clock-out" : r.status === "late" ? "Late" : r.status === "absent" ? "Absent" : "Half day"}{r.check_in ? `, in at ${fmtTime(r.check_in)}` : ""}</span></p>
              <p className="mt-0.5 text-gray-700">&ldquo;{r.staff_reason}&rdquo;</p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              {!r.excused_at && <Button size="sm" variant="outline" className="h-7" onClick={() => onExcuse({ id: r.id, name: r.hr_employees?.profiles?.full_name || r.hr_employees?.full_name || "", date: r.date, status: r.status, suggested: r.staff_reason }, load)}>Excuse</Button>}
              <Button size="sm" variant="ghost" className="h-7" onClick={() => run(r.id, "seen")}>Seen</Button>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-amber-800">Excuse turns the day into Present with your reason. The employee is not notified.</p>
    </div>
  );
}

/** The day at a glance, as Keka's "My Team" shows it. Click one to show only those people. */
const WORKED = ["present", "late", "half_day", "work_from_home"];
/** Days that can be excused: late, half day, or absent after coming in (left too early). */
const excusable = (r: TeamRow) => r.status === "late" || r.status === "half_day" || (r.status === "absent" && !!r.check_in);
const CARDS: { key: string; label: string; color: string; test: (r: TeamRow) => boolean }[] = [
  { key: "in", label: "In today", color: "text-green-700 bg-green-50", test: (r) => !!r.check_in },
  { key: "on_time", label: "On time", color: "text-emerald-700 bg-emerald-50", test: (r) => !!r.check_in && !r.late_by && r.status !== "late" && !r.wfh_request },
  { key: "late", label: "Late arrivals", color: "text-yellow-700 bg-yellow-50", test: (r) => !!r.check_in && (!!r.late_by || r.status === "late") },
  { key: "not_in", label: "Not in yet", color: "text-slate-700 bg-slate-100", test: (r) => r.status === "not_in" },
  { key: "on_leave", label: "On leave", color: "text-blue-700 bg-blue-50", test: (r) => r.status === "on_leave" || (!!r.leave_name && !r.check_in) },
  { key: "wfh", label: "Work from home", color: "text-purple-700 bg-purple-50", test: (r) => !!r.wfh },
  { key: "remote", label: "Remote clock-ins", color: "text-sky-700 bg-sky-50", test: (r) => !!r.remote },
  { key: "absent", label: "Absent", color: "text-red-700 bg-red-50", test: (r) => r.status === "absent" },
  { key: "no_out", label: "No clock-out", color: "text-orange-700 bg-orange-50", test: (r) => !!r.check_in && !r.check_out && WORKED.includes(r.status) && r.date < istToday() },
];

/** This person's attendance calendar for the month of the day being looked at. */
const calendarHref = (employeeId: string, date: string) =>
  `/dashboard/hrms/attendance?tab=calendar&employee_id=${employeeId}&year=${Number(date.slice(0, 4))}&month=${Number(date.slice(5, 7))}`;

/** Calendar, the day on the map, and the profile, for one person. */
function RowShortcuts({ employeeId, date, name }: { employeeId: string; date: string; name: string }) {
  const cls = "inline-flex items-center gap-1 rounded-md p-1.5 text-indigo-600 hover:bg-indigo-50";
  return (
    <>
      <Link href={calendarHref(employeeId, date)} title="Calendar" aria-label={`${name}: calendar`} className={cls}><CalendarDays className="h-3.5 w-3.5" /><span className="text-[11px] font-medium lg:hidden">Calendar</span></Link>
      <DayMapButton employeeId={employeeId} date={date} className="p-1.5" />
      <Link href={`/dashboard/hrms/employees/${employeeId}`} title="Profile" aria-label={`${name}: profile`} className={cls}><UserRound className="h-3.5 w-3.5" /><span className="text-[11px] font-medium lg:hidden">Profile</span></Link>
    </>
  );
}

export function TeamAttendance({ isTeamLead }: { isTeamLead: boolean }) {
  const role = useShellProfile()?.role;
  const boss = role === "super_admin";
  const hr = boss || role === "hr";
  const [date, setDate] = useState(istToday());
  const [sort, setSort] = useState<SortKey>("id_asc");
  const { rows, reload } = useTeam(date);
  const shift = (d: number) => { const x = new Date(`${date}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); setDate(x.toISOString().slice(0, 10)); };
  const [only, setOnly] = useState<string | null>(null);
  const card = CARDS.find((c) => c.key === only);
  const shown = (rows ?? []).filter((r) => !card || card.test(r));

  const [excusing, setExcusing] = useState<ExcuseTarget | null>(null);
  const [excuseAll, setExcuseAll] = useState(false);
  const afterExcuse = useRef<() => void>(() => {});
  const openExcuse = (t: ExcuseTarget, after: () => void = () => {}) => { afterExcuse.current = after; setExcusing(t); };
  const wide = useWide();
  const cols = boss ? 6 : 5;
  const { widths, save: saveWidths, reset: resetWidths } = useColumnWidths(cols);
  const tableRef = useRef<HTMLTableElement>(null);
  /** Drag the right edge of column i: it grows, the next one shrinks. */
  function startResize(i: number, e: React.PointerEvent) {
    e.preventDefault();
    const total = tableRef.current?.getBoundingClientRect().width ?? 1;
    const x0 = e.clientX, w0 = [...widths];
    const move = (ev: PointerEvent) => {
      const next = [...w0];
      let d = ((ev.clientX - x0) / total) * 100;
      if (d >= 0) {
        // Growing: take the space from the columns to the right, nearest first.
        for (let j = i + 1; j < next.length && d > 0; j++) { const t = Math.min(d, next[j] - MIN_W); next[j] -= t; next[i] += t; d -= t; }
      } else {
        // Shrinking: the next column gets the space.
        const t = Math.min(-d, next[i] - MIN_W); next[i] -= t; next[i + 1] += t;
      }
      saveWidths(next);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.style.cursor = ""; };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  const excuseRow = (r: TeamRow) => r.record_id && openExcuse({ id: r.record_id, name: nameOf(r), date: r.date, status: r.status, suggested: r.staff_reason ?? "" });

  async function run(r: TeamRow, action: "unexcuse" | "seen") {
    if (!r.record_id) return;
    try { await act(r.record_id, action); toast.success(action === "unexcuse" ? "Excuse undone" : "Marked as seen"); reload(); }
    catch (e) { toast.error((e as Error).message); }
  }

  return (
    <div className="space-y-5">
      {hr && <ReasonsWaiting onChange={reload} onExcuse={(t, after) => openExcuse(t, after)} />}
      <ExcuseDialog target={excusing} close={() => setExcusing(null)} done={() => { reload(); afterExcuse.current(); }} />
      {hr && <ExcuseAllDialog open={excuseAll} rows={rows ?? []} date={date} focus={card ? { label: card.label, ids: new Set(shown.map((r) => r.id)) } : null} close={() => setExcuseAll(false)} done={reload} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="icon" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <input type="date" value={date} max={istToday()} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm" />
        <Button variant="outline" size="icon" onClick={() => shift(1)} disabled={date >= istToday()}><ChevronRight className="h-4 w-4" /></Button>
        {date === istToday() && <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-600">Today</span>}
        <span className="text-xs text-muted-foreground">{rows ? `${rows.length} people` : ""}</span>
        {hr && rows && rows.some((r) => r.record_id && !r.excused && excusable(r)) && (
          <Button variant="outline" size="sm" className="h-9 gap-2" onClick={() => setExcuseAll(true)}>
            <CheckCircle2 className="h-4 w-4" />Excuse all
          </Button>
        )}
        <div className="ml-auto"><SortSelect value={sort} onChange={setSort} keys={["id_asc", "id_desc", "name_asc", "name_desc"]} className="h-9 w-[170px]" /></div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-8">
        {CARDS.filter((c) => c.key !== "no_out" || date < istToday()).filter((c) => c.key !== "not_in" || date === istToday()).map((s) => (
          <button key={s.key} type="button" onClick={() => setOnly(only === s.key ? null : s.key)}
            className={cn("rounded-xl p-3 text-left transition", s.color, only === s.key ? "ring-2 ring-indigo-400" : "hover:brightness-95")}>
            <p className="text-xs font-medium opacity-80">{s.label}</p>
            <p className="mt-1 text-2xl font-bold">{rows ? rows.filter(s.test).length : "—"}</p>
          </button>
        ))}
      </div>
      {card && <p className="-mt-2 text-xs text-muted-foreground">Showing {card.label.toLowerCase()} only · <button className="underline" onClick={() => setOnly(null)}>show everyone</button></p>}

      <div className="overflow-hidden rounded-xl border border-gray-100 bg-white">
        <div className="overflow-x-auto">
          <table ref={tableRef} className="w-full text-sm lg:table-fixed">
            {wide && <colgroup>{widths.map((w, i) => <col key={COLS[i]} style={{ width: `${w}%` }} />)}</colgroup>}
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                {["Employee", "Check in", "Check out", "Hours", "Status", ...(boss ? [""] : [])].map((label, i) => (
                  <th key={i} className={cn("relative px-4 py-3", i > 0 && "hidden lg:table-cell")}>
                    {label}
                    {wide && i < cols - 1 && (
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={`Resize ${label || "column"}`}
                        title="Drag to resize. Double-click to reset all columns."
                        onPointerDown={(e) => startResize(i, e)}
                        onDoubleClick={resetWidths}
                        className="absolute right-0 top-0 z-10 flex h-full w-2 cursor-col-resize touch-none select-none items-center justify-center hover:bg-indigo-100"
                      ><span className="h-4 w-px bg-gray-300" /></span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!rows ? [...Array(8)].map((_, i) => (
                <tr key={i} className="border-b border-gray-50">{[...Array(boss ? 6 : 5)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 animate-pulse rounded bg-gray-100" /></td>)}</tr>
              )) : shown.length === 0 ? (
                <tr><td colSpan={boss ? 6 : 5} className="py-12 text-center text-gray-400">{isTeamLead ? "Nobody reports to you yet" : "No active employees"}</td></tr>
              ) : sortPeople(shown, sort, { code: (r) => r.hr_employees?.employee_code, name: nameOf }).map((r) => {
                const sc = STATUS[r.status] ?? STATUS.absent;
                const name = nameOf(r);
                return (
                  <tr key={r.id} className="group border-b border-gray-50 align-top hover:bg-gray-50">
                    <td className="px-4 py-3">
                      {boss ? (
                        // The CEO: the name opens this person's attendance calendar for the month.
                        <Link href={calendarHref(r.employee_id, date)} className="flex items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-indigo-300" title={`Open ${name}'s calendar`}>
                          <Avatar className="h-8 w-8"><AvatarImage src={r.hr_employees?.profiles?.avatar_url ?? undefined} /><AvatarFallback className="bg-indigo-100 text-xs text-indigo-700">{initials(name)}</AvatarFallback></Avatar>
                          <div className="min-w-0"><p className="font-medium text-gray-900 group-hover:text-indigo-700 group-hover:underline">{name}</p><p className="text-xs text-gray-400">{r.hr_employees?.designation}</p></div>
                        </Link>
                      ) : null}
                      {/* Phones: the row becomes a card, so nothing scrolls sideways. */}
                      <div className="mt-2 space-y-1.5 pl-11 lg:hidden">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-700">
                          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", sc.color)}>{sc.icon}{sc.label}</span>
                          {r.excused && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700" title={r.excuse_reason ?? undefined}>Excused{r.excuse_reason ? `: ${r.excuse_reason}` : ""}</span>}
                          {r.check_in && <span className="inline-flex items-center">In {fmtTime(r.check_in)}{r.wfh_request ? <WfhTag /> : <SourceTag s={punchSource(r, "in")} />}</span>}
                          {r.check_out && <span>Out {fmtTime(r.check_out)}</span>}
                        </div>
                        {!!r.late_by && <p className="text-[11px] text-amber-700">{fmtMinutes(r.late_by)} late</p>}
                        {r.leave_name && <p className="text-[11px] text-blue-700">{r.leave_name}</p>}
                        {r.status === "holiday" && r.holiday && <p className="text-[11px] text-pink-700">{r.holiday}</p>}
                        {r.staff_reason ? <p className="flex items-start gap-1 text-[11px] text-amber-800"><MessageSquare className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-2">{r.staff_reason}</span></p> : null}
                        {boss && (
                          <div className="flex flex-wrap items-center gap-1">
                            <RowShortcuts employeeId={r.employee_id} date={date} name={name} />
                            {r.record_id && excusable(r) && !r.excused && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => excuseRow(r)}>Excuse</Button>}
                            {r.record_id && r.staff_reason && !r.reason_seen && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => run(r, "seen")}>Seen</Button>}
                            {r.status !== "upcoming" && <AttendanceFix key={"m" + r.employee_id + date} employee={r.employee_id} date={date} refresh={reload} label="Edit" />}
                          </div>
                        )}
                      </div>
                      {boss ? null : (
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8"><AvatarImage src={r.hr_employees?.profiles?.avatar_url ?? undefined} /><AvatarFallback className="bg-indigo-100 text-xs text-indigo-700">{initials(name)}</AvatarFallback></Avatar>
                          <div><p className="font-medium text-gray-900">{name}</p><p className="text-xs text-gray-400">{r.hr_employees?.designation}</p></div>
                        </div>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 text-gray-700 lg:table-cell">
                      {fmtTime(r.check_in)}{r.check_in && (r.wfh_request ? <WfhTag /> : <SourceTag s={punchSource(r, "in")} />)}
                      {r.check_in && !r.wfh_request && <PlaceLine l={r.check_in_location} />}
                      {!!r.late_by && <p className="mt-0.5 text-[11px] text-amber-700">{fmtMinutes(r.late_by)} late</p>}
                    </td>
                    <td className="hidden px-4 py-3 text-gray-700 lg:table-cell">
                      {fmtTime(r.check_out)}{r.check_out && (r.wfh_request ? <WfhTag /> : <SourceTag s={punchSource(r, "out")} />)}
                      {r.check_out && !r.wfh_request && <PlaceLine l={r.check_out_location} />}
                      {r.check_in && !r.check_out && r.date < istToday() && <p className="mt-0.5 text-[11px] text-red-600">No clock-out</p>}
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-gray-600 lg:table-cell">
                      {fmtMinutes(r.work_minutes)}
                      {r.check_in && <DayMapButton employeeId={r.employee_id} date={date} className="ml-1 align-middle" />}
                    </td>
                    <td className="hidden px-4 py-3 lg:table-cell">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", sc.color)}>{sc.icon}{sc.label}</span>
                      {r.status === "late" && r.late_minutes ? <span className="ml-1 text-[10px] text-gray-400">+{r.late_minutes}m</span> : null}
                      {r.excused && <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">Excused{r.excused_from === "half_day" ? " half day" : r.excused_from === "late" ? " late" : ""}</span>}
                      {r.excused && r.excuse_reason && <p className="mt-1 line-clamp-2 text-[11px] text-emerald-800" title={r.excuse_reason}>Excuse: {r.excuse_reason}</p>}
                      {r.leave_name && <p className="mt-1 text-[11px] text-blue-700">{r.leave_name}</p>}
                      {r.status === "holiday" && r.holiday && <p className="mt-1 text-[11px] text-pink-700">{r.holiday}</p>}
                      {r.early_leave_reason ? <p className="mt-1 max-w-[220px] text-[11px] text-amber-700" title={r.early_leave_reason}>Left early: {r.early_leave_reason}</p> : null}
                      {r.staff_reason ? (
                        <p className={cn("mt-1 flex max-w-[240px] items-start gap-1 text-[11px]", r.reason_seen ? "text-gray-500" : "font-medium text-amber-800")} title={r.staff_reason}>
                          <MessageSquare className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-2">{r.staff_reason}</span>
                        </p>
                      ) : null}
                    </td>
                    {boss && (
                      <td className="hidden px-4 py-3 text-right lg:table-cell">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {r.record_id && excusable(r) && !r.excused && (
                            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => excuseRow(r)} title="Mark as present. They are not told.">Excuse</Button>
                          )}
                          {r.record_id && r.excused && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => run(r, "unexcuse")}>Undo excuse</Button>}
                          {r.record_id && r.staff_reason && !r.reason_seen && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => run(r, "seen")}>Seen</Button>}
                          {r.status !== "upcoming" && <AttendanceFix key={r.employee_id + date} employee={r.employee_id} date={date} refresh={reload} label="Edit" />}
                          {/* Shortcuts: always shown on phones and tablets, on hover (or keyboard focus) on a computer. */}
                          <div className="hidden items-center gap-0.5 transition-opacity sm:flex lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                            <RowShortcuts employeeId={r.employee_id} date={date} name={name} />
                          </div>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {boss && <p className="text-[11px] text-muted-foreground">Edit and Excuse change the day without notifying the employee. Only correction decisions are sent to staff.</p>}
      <TeamCalendar />
    </div>
  );
}

/** Where people clocked in and out on a day (app and Keka), then the location checks during working hours. */
export function AttendanceLocations() {
  const [date, setDate] = useState(istToday());
  const { rows } = useTeam(date);
  const placed = (rows ?? []).filter((r) => r.check_in_location || r.check_out_location);
  const noPlace = (rows ?? []).filter((r) => r.check_in && !r.check_in_location);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <input type="date" value={date} max={istToday()} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm" />
        <span className="text-xs text-muted-foreground">Places from the app and from Keka.</span>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-indigo-500" />Clock-in and clock-out places</h3>
          <span className="text-xs text-muted-foreground">{rows ? `${placed.length} with a place${noPlace.length ? ` · ${noPlace.length} clocked in without a place` : ""}` : ""}</span>
        </div>
        {!rows ? <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p> : placed.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No places recorded on this day.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="p-3">Person</th><th className="p-3">Clock-in</th><th className="p-3">Clock-out</th></tr></thead>
              <tbody>
                {placed.map((r) => (
                  <tr key={r.id} className="border-t align-top">
                    <td className="p-3"><p className="font-medium">{nameOf(r)}</p><p className="text-xs text-muted-foreground">{r.hr_employees.employee_code}</p></td>
                    <td className="p-3">{fmtTime(r.check_in)}{r.check_in && <SourceTag s={punchSource(r, "in")} />}<PlaceLine l={r.check_in_location} /></td>
                    <td className="p-3">{fmtTime(r.check_out)}{r.check_out && <SourceTag s={punchSource(r, "out")} />}<PlaceLine l={r.check_out_location} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <LocationChecksReport date={date} embedded />
    </div>
  );
}
