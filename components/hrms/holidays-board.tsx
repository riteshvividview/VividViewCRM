"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faChevronLeft, faChevronRight, faPlus, faPen, faTrashCan, faRotate, faMagnifyingGlass,
} from "@fortawesome/free-solid-svg-icons";
import { faGoogle } from "@fortawesome/free-brands-svg-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";


interface Holiday {
  id: string; name: string; date: string; holiday_type: string;
  department_ids?: string[] | null; source?: string | null; tentative?: boolean | null;
}

const TYPES: Record<string, { label: string; chip: string; day: string; dot: string }> = {
  company:  { label: "Company",  chip: "bg-indigo-50 text-indigo-700 border-indigo-200",   day: "bg-indigo-600 text-white",        dot: "bg-indigo-600" },
  national: { label: "National", chip: "bg-emerald-50 text-emerald-700 border-emerald-200", day: "bg-emerald-600 text-white",       dot: "bg-emerald-600" },
  regional: { label: "Regional", chip: "bg-sky-50 text-sky-700 border-sky-200",             day: "bg-sky-500 text-white",           dot: "bg-sky-500" },
  optional: { label: "Optional", chip: "bg-amber-50 text-amber-800 border-amber-200",       day: "bg-amber-100 text-amber-900 ring-1 ring-amber-300", dot: "bg-amber-400" },
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);
const weekday = (iso: string) => dayOf(iso).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
const daysUntil = (iso: string, today: string) => Math.round((dayOf(iso).getTime() - dayOf(today).getTime()) / 86400000);

export function HolidaysBoard() {
  const today = todayIST();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [month, setMonth] = useState<number | "all">(Number(today.slice(5, 7)) - 1);
  const [type, setType] = useState("all");
  const [query, setQuery] = useState("");
  const [upcoming, setUpcoming] = useState(false);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [calMonth, setCalMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [editing, setEditing] = useState<Holiday | null>(null);
  const [form, setForm] = useState({ name: "", date: "", holiday_type: "company" });
  const [dialog, setDialog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Holiday | null>(null);

  const load = useCallback(async (y: number) => {
    setLoading(true);
    const res = await fetch(`/api/hrms/attendance/holidays?from=${y}-01-01&to=${y}-12-31&sync=1`);
    const json = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) { toast.error(json.error ?? "Could not load holidays"); return; }
    setHolidays(json.holidays ?? []);
    if (json.added) toast.success(`${json.added} new public holiday${json.added === 1 ? "" : "s"} added from the calendar as Optional`);
  }, []);
  useEffect(() => { load(year); }, [load, year]);

  // The calendar follows the month picked in the filter.
  useEffect(() => { if (month !== "all") setCalMonth(month); }, [month]);

  const byDate = useMemo(() => {
    const m = new Map<string, Holiday[]>();
    for (const h of holidays) m.set(h.date, [...(m.get(h.date) ?? []), h]);
    return m;
  }, [holidays]);

  const shown = useMemo(() => holidays.filter((h) =>
    (month === "all" || Number(h.date.slice(5, 7)) - 1 === month) &&
    (type === "all" || h.holiday_type === type) &&
    (!upcoming || h.date >= today) &&
    (!query.trim() || h.name.toLowerCase().includes(query.trim().toLowerCase())),
  ), [holidays, month, type, upcoming, query, today]);

  const groups = useMemo(() => {
    const g = new Map<number, Holiday[]>();
    for (const h of shown) { const m = Number(h.date.slice(5, 7)) - 1; g.set(m, [...(g.get(m) ?? []), h]); }
    return [...g.entries()].sort((a, b) => a[0] - b[0]);
  }, [shown]);

  const perMonth = useMemo(() => {
    const c = Array(12).fill(0) as number[];
    for (const h of holidays) c[Number(h.date.slice(5, 7)) - 1]++;
    return c;
  }, [holidays]);

  const paidDays = holidays.filter((h) => h.holiday_type !== "optional").length;
  const optionalDays = holidays.length - paidDays;
  const next = holidays.find((h) => h.date >= today && h.holiday_type !== "optional") ?? holidays.find((h) => h.date >= today);

  function openAdd(date = "") {
    setEditing(null);
    setForm({ name: "", date, holiday_type: "company" });
    setDialog(true);
  }
  function openEdit(h: Holiday) {
    setEditing(h);
    setForm({ name: h.name, date: h.date, holiday_type: h.holiday_type });
    setDialog(true);
  }

  async function save() {
    if (!form.name.trim()) { toast.error("Write the holiday name"); return; }
    if (!form.date) { toast.error("Pick the date"); return; }
    setSaving(true);
    const res = editing
      ? await fetch(`/api/hrms/attendance/holidays/${editing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) })
      : await fetch("/api/hrms/attendance/holidays", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { toast.error(json.error ?? "Could not save"); return; }
    toast.success(editing ? "Holiday updated" : "Holiday added");
    setDialog(false);
    const y = Number(form.date.slice(0, 4));
    if (y !== year) setYear(y); else load(year);
  }

  async function changeType(h: Holiday, holiday_type: string) {
    const res = await fetch(`/api/hrms/attendance/holidays/${h.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ holiday_type }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? "Could not change"); return; }
    setHolidays((all) => all.map((x) => (x.id === h.id ? { ...x, holiday_type } : x)));
    toast.success(`${h.name} is now ${TYPES[holiday_type]?.label ?? holiday_type}`);
  }

  async function remove() {
    if (!removing) return;
    const res = await fetch(`/api/hrms/attendance/holidays/${removing.id}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? "Could not remove"); return; }
    toast.success("Holiday removed");
    setHolidays((all) => all.filter((x) => x.id !== removing.id));
    setRemoving(null);
  }

  async function refresh() {
    setSyncing(true);
    const res = await fetch(`/api/hrms/attendance/holidays/sync?year=${year}`, { method: "POST" });
    const json = await res.json().catch(() => ({}));
    setSyncing(false);
    if (!res.ok) { toast.error(json.error ?? "Could not reach the holiday calendar"); return; }
    toast.success(json.added ? `${json.added} new public holiday${json.added === 1 ? "" : "s"} added as Optional` : "Up to date. No new public holidays.");
    load(year);
  }

  // ── Calendar grid (Mon first) ──
  const first = new Date(Date.UTC(year, calMonth, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(year, calMonth + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${year}-${pad(calMonth + 1)}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  const calList = holidays.filter((h) => Number(h.date.slice(5, 7)) - 1 === calMonth);

  function stepCal(d: number) {
    const m = calMonth + d;
    if (m < 0) { setYear(year - 1); setCalMonth(11); if (month !== "all") setMonth(11); return; }
    if (m > 11) { setYear(year + 1); setCalMonth(0); if (month !== "all") setMonth(0); return; }
    setCalMonth(m);
    if (month !== "all") setMonth(m);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4 min-w-0">
        {/* Summary */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border bg-card p-3.5">
            <p className="text-xs text-muted-foreground">Paid holidays in {year}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{paidDays}</p>
          </div>
          <div className="rounded-xl border bg-card p-3.5">
            <p className="text-xs text-muted-foreground">Optional</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{optionalDays}</p>
          </div>
          <div className="rounded-xl border bg-card p-3.5 min-w-0">
            <p className="text-xs text-muted-foreground">Next holiday{next?.holiday_type === "optional" ? " (optional)" : ""}</p>
            {next ? (
              <>
                <p className="mt-1 truncate text-sm font-semibold">{next.name}</p>
                <p className="text-xs text-muted-foreground">{dayOf(next.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })} · {daysUntil(next.date, today) === 0 ? "today" : `in ${daysUntil(next.date, today)} days`}</p>
              </>
            ) : <p className="mt-1 text-sm text-muted-foreground">None left in {year}</p>}
          </div>
        </div>

        {/* Filters */}
        <div className="rounded-xl border bg-card p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-9 w-[96px]"><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: 7 }, (_, i) => thisYear - 1 + i).map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="h-9 w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {Object.entries(TYPES).map(([v, t]) => <SelectItem key={v} value={v}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="relative min-w-[160px] flex-1">
              <FontAwesomeIcon icon={faMagnifyingGlass} className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a holiday" className="h-9 pl-9" />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Switch checked={upcoming} onCheckedChange={setUpcoming} />Upcoming only
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setMonth("all")} className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", month === "all" ? "border-indigo-600 bg-indigo-600 text-white" : "hover:bg-muted")}>All months</button>
            {MONTHS.map((m, i) => (
              <button key={m} type="button" onClick={() => setMonth(i)}
                className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", month === i ? "border-indigo-600 bg-indigo-600 text-white" : perMonth[i] ? "hover:bg-muted" : "text-muted-foreground/60 hover:bg-muted")}>
                {m}{perMonth[i] > 0 && <span className={cn("ml-1 tabular-nums", month === i ? "text-white/80" : "text-muted-foreground")}>{perMonth[i]}</span>}
              </button>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <FontAwesomeIcon icon={faGoogle} className="h-3 w-3" />
            Public holidays and main festivals (Sankranti, Ugadi, Ganesh Chaturthi and more) come in by themselves from the Indian holiday calendar as Optional, for any year up to 5 years ahead. Make one Company to give the day off. Add Telangana-only days like Bonalu yourself.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={refresh} disabled={syncing}>
              <FontAwesomeIcon icon={faRotate} spin={syncing} className="mr-2 h-3.5 w-3.5" />Refresh from calendar
            </Button>
            <Button size="sm" onClick={() => openAdd()} className="bg-indigo-600 text-white hover:bg-indigo-700">
              <FontAwesomeIcon icon={faPlus} className="mr-2 h-3.5 w-3.5" />Add holiday
            </Button>
          </div>
        </div>

        {/* List */}
        <div className="rounded-xl border bg-card overflow-hidden">
          {loading ? (
            <div className="space-y-2 p-4">{[...Array(5)].map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />)}</div>
          ) : groups.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-sm font-medium">No holidays {month === "all" ? `in ${year}` : `in ${MONTHS_LONG[month]} ${year}`}</p>
              <p className="mt-1 text-xs text-muted-foreground">Change the filters, or add one.</p>
            </div>
          ) : groups.map(([m, list]) => (
            <div key={m}>
              <div className="sticky top-0 z-[1] flex items-center justify-between border-b bg-muted/50 px-4 py-2 backdrop-blur">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{MONTHS_LONG[m]} {year}</p>
                <p className="text-xs text-muted-foreground">{list.length} holiday{list.length === 1 ? "" : "s"}</p>
              </div>
              {list.map((h) => {
                const t = TYPES[h.holiday_type] ?? TYPES.company;
                const past = h.date < today;
                const wd = weekday(h.date);
                return (
                  <div key={h.id} className={cn("group flex items-center gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-muted/30", past && "opacity-60")}>
                    <div className={cn("flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border", t.chip)}>
                      <span className="text-lg font-semibold leading-none tabular-nums">{Number(h.date.slice(8, 10))}</span>
                      <span className="mt-0.5 text-[10px] font-medium uppercase">{MONTHS[m]}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{h.name}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={cn(wd === "Sunday" && "text-rose-600")}>{wd}{wd === "Sunday" ? " (already off)" : ""}</span>
                        {h.source === "google" && <span className="inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[10px]"><FontAwesomeIcon icon={faGoogle} className="h-2.5 w-2.5" />From calendar</span>}
                        {h.tentative && <span className="rounded-full border border-orange-200 bg-orange-50 px-1.5 py-px text-[10px] font-medium text-orange-700">Date may change</span>}
                        {!!h.department_ids?.length && <span>{h.department_ids.length} department{h.department_ids.length > 1 ? "s" : ""}</span>}
                      </p>
                    </div>
                    <Select value={h.holiday_type} onValueChange={(v) => changeType(h, v)}>
                      <SelectTrigger className={cn("h-8 w-[116px] border text-xs font-medium", t.chip)}><SelectValue /></SelectTrigger>
                      <SelectContent>{Object.entries(TYPES).map(([v, x]) => <SelectItem key={v} value={v}>{x.label}</SelectItem>)}</SelectContent>
                    </Select>
                    <div className="flex gap-0.5">
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={() => openEdit(h)} aria-label="Edit"><FontAwesomeIcon icon={faPen} className="h-3.5 w-3.5" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50" onClick={() => setRemoving(h)} aria-label="Remove"><FontAwesomeIcon icon={faTrashCan} className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Calendar */}
      <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-xl border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => stepCal(-1)} aria-label="Previous month" className="rounded-md p-1.5 hover:bg-muted"><FontAwesomeIcon icon={faChevronLeft} className="h-3.5 w-3.5" /></button>
            <p className="text-sm font-semibold">{MONTHS_LONG[calMonth]} {year}</p>
            <button type="button" onClick={() => stepCal(1)} aria-label="Next month" className="rounded-md p-1.5 hover:bg-muted"><FontAwesomeIcon icon={faChevronRight} className="h-3.5 w-3.5" /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEK.map((w) => <span key={w} className="pb-1 text-[11px] font-medium text-muted-foreground">{w}</span>)}
            {cells.map((d, i) => {
              if (!d) return <span key={i} />;
              const hs = byDate.get(d) ?? [];
              const main = hs.find((h) => h.holiday_type !== "optional") ?? hs[0];
              const sunday = i % 7 === 6;
              return (
                <button key={d} type="button" title={hs.map((h) => `${h.name} (${TYPES[h.holiday_type]?.label ?? h.holiday_type})`).join("\n") || "Add a holiday on this day"}
                  onClick={() => (main ? openEdit(main) : openAdd(d))}
                  className={cn("relative flex h-10 items-center justify-center rounded-lg text-sm tabular-nums transition-colors",
                    main ? TYPES[main.holiday_type]?.day : sunday ? "text-muted-foreground/50 hover:bg-muted" : "hover:bg-muted",
                    d === today && !main && "ring-1 ring-indigo-400 font-semibold")}>
                  {Number(d.slice(8))}
                  {hs.length > 1 && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-white/90 ring-1 ring-black/10" />}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
            {Object.entries(TYPES).map(([v, t]) => <span key={v} className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><span className={cn("h-2 w-2 rounded-full", t.dot)} />{t.label}</span>)}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">Click a holiday to change it, or an empty day to add one.</p>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">In {MONTHS_LONG[calMonth]}</p>
          {calList.length === 0 ? <p className="text-sm text-muted-foreground">No holidays this month.</p> : (
            <ul className="space-y-2">
              {calList.map((h) => (
                <li key={h.id} className="flex items-center gap-2.5 text-sm">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", TYPES[h.holiday_type]?.dot)} />
                  <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{Number(h.date.slice(8))} {MONTHS[calMonth]}</span>
                  <span className="truncate">{h.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{editing ? "Edit holiday" : "Add holiday"}</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5"><Label>Holiday name</Label><Input placeholder="e.g. Diwali" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={form.holiday_type} onValueChange={(v) => setForm({ ...form, holiday_type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(TYPES).map(([v, t]) => <SelectItem key={v} value={v}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Company, National and Regional are days off. Optional isn&apos;t.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving} className="bg-indigo-600 text-white hover:bg-indigo-700">{saving ? "Saving..." : editing ? "Save" : "Add"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Remove holiday?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove <span className="font-medium text-foreground">{removing?.name}</span> from the holiday calendar?
            {removing?.source === "google" && " It won't be added back from the calendar."}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" onClick={remove}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
