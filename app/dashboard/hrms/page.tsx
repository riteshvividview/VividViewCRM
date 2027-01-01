"use client";

import { useHrmsLive } from "@/components/hrms/hrms-live";

import { useLocationChecks } from "@/components/hrms/location-checks";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Cake, PartyPopper, Plane, CalendarDays, Megaphone, UserPlus, Users, LogIn, LogOut,
  ArrowRight, Loader2, Receipt, LifeBuoy, CalendarPlus, Inbox, CheckCircle2,
} from "@/components/shared/fa-icons";
import { toast } from "sonner";
import { EarlyClockOut } from "@/components/hrms/early-clock-out";
import { ScannerAlert } from "@/components/hrms/scanner-alert";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faThumbtack } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useFeature } from "@/lib/supabase/profile-context";
import { hrmsFeatureKey } from "@/lib/hrms/features";
import { punchSource, staffSourceLabel } from "@/lib/hrms/punch-source";

import { readPosition, geoErrorMessage } from "@/lib/hrms/geo";
// ── Types ─────────────────────────────────────────────────────────────────────
interface Person { id: string; name: string; avatar_url: string | null; designation: string | null; department: string | null }
interface HomeData {
  probation_due?: { id: string; name: string; end: string; designation: string | null }[];
  today: string;
  is_hr: boolean;
  me: (Person & { employee_code: string; manager: Person | null }) | null;
  team: (Person & { on_leave: boolean; is_manager: boolean })[];
  on_leave_today: (Person & { leave_type: string; half_day: boolean; until: string; in_my_team: boolean })[];
  birthdays: (Person & { date: string; in_days: number })[];
  anniversaries: (Person & { date: string; in_days: number; years: number })[];
  new_joiners: (Person & { joined: string })[];
  holidays: { name: string; date: string; holiday_type: string }[];
  announcements: { id: string; title: string; body: string; category: string; pinned: boolean; created_at: string }[];
  head?: boolean;
  leave_balances: { leave_type_id: string; name: string; code: string; total: number; used: number; pending: number; available: number; period?: "cycle" | "year" }[];
  my_leaves: { id: string; from_date: string; to_date: string; days_count: number; status: string; hr_leave_types: { name: string } | null }[];
  pending_approvals: number;
  stats: null | { headcount: number; present_today: number; on_leave_today: number; new_this_month: number; open_tickets: number | null; pending_expenses: number; pending_exits: number; pending_corrections: number; pending_comp_offs: number; pending_joiners?: number; pending_reasons?: number };
  setup: null | { label: string; desc: string; href: string; done: boolean }[];
}
interface Punch {
  attendance: { check_in: string | null; check_out: string | null; status: string; source?: string | null; check_in_source?: string | null; check_out_source?: string | null } | null;
  shift?: { name: string; full_day_threshold_minutes: number | null; half_day_threshold_minutes?: number | null; end_time?: string | null } | null;
}

// ── Small Notion-style building blocks ────────────────────────────────────────
function initials(name: string) {
  return name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

function Avatar({ p, size = 28 }: { p: { name: string; avatar_url: string | null }; size?: number }) {
  return p.avatar_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={p.avatar_url} alt="" className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-full bg-muted text-muted-foreground flex items-center justify-center text-[10px] font-medium shrink-0" style={{ width: size, height: size }}>
      {initials(p.name)}
    </span>
  );
}

const TONES = {
  violet: "bg-violet-50 text-violet-500 dark:bg-violet-500/10 dark:text-violet-300",
  emerald: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300",
  sky: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300",
  rose: "bg-rose-50 text-rose-500 dark:bg-rose-500/10 dark:text-rose-300",
  indigo: "bg-indigo-50 text-indigo-500 dark:bg-indigo-500/10 dark:text-indigo-300",
} as const;
type Tone = keyof typeof TONES;

function Section({ title, icon: Icon, action, children, className, tone = "violet" }: {
  title: string; icon: React.ElementType; action?: React.ReactNode; children: React.ReactNode; className?: string; tone?: Tone;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card shadow-sm", className)}>
      <header className="flex h-11 items-center justify-between gap-2 border-b px-3 sm:h-12 sm:px-4">
        <h2 className="flex min-w-0 items-center gap-2 text-[13px] font-semibold sm:gap-2.5 sm:text-sm"><span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-lg sm:h-7 sm:w-7", TONES[tone])}><Icon className="h-3 w-3 sm:h-3.5 sm:w-3.5" /></span><span className="truncate">{title}</span></h2>
        {action}
      </header>
      <div className="p-2">{children}</div>
    </section>
  );
}

function PersonRow({ p, meta, right }: { p: Person; meta?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-muted/60 sm:gap-3 sm:px-2">
      <Avatar p={p} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] sm:text-sm">{p.name}</p>
        <p className="text-xs text-muted-foreground truncate">{meta ?? [p.designation, p.department].filter(Boolean).join(" · ")}</p>
      </div>
      {right && <span className="shrink-0 text-[11px] text-muted-foreground sm:text-xs">{right}</span>}
    </div>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-2 py-5 text-center text-xs text-muted-foreground sm:py-6 sm:text-sm">{children}</p>;

const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const fmtWeekday = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—");
const whenLabel = (n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

// ── Clock-in card ─────────────────────────────────────────────────────────────
const isPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const clock = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const hm = (mins: number) => `${Math.floor(mins / 60)}h ${String(Math.floor(mins % 60)).padStart(2, "0")}m`;

/** A fresh position. On a phone check-in needs it; elsewhere it is saved when the browser gives it. */
function getLocation(): Promise<{ latitude: number; longitude: number; accuracy: number } | string> {
  return readPosition().then((r) => (typeof r === "string" ? geoErrorMessage(r) : r));
}

function ClockCard() {
  const locChecks = useLocationChecks();
  const [punch, setPunch] = useState<Punch | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [confirmEarly, setConfirmEarly] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/hrms/attendance/punch");
    setPunch(res.ok ? await res.json() : { attendance: null });
  }, []);
  useHrmsLive(load); // Ritesh's changes show up live

  useEffect(() => {
    load();
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [load]);

  async function act(action: "check_in" | "check_out", earlyReason?: string) {
    setBusy(true);
    const phone = isPhone();
    const location = await getLocation();
    // Location is required to clock in or out (unless the CEO made this person exempt).
    if (typeof location === "string" && (phone || locChecks.applies)) { setBusy(false); toast.error(location); return; }
    const res = await fetch("/api/hrms/attendance/punch", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, location: typeof location === "string" ? null : location, source: phone ? "mobile" : "web", early_reason: earlyReason || undefined }),
    });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) { toast.error(json.error ?? "Failed"); return; }
    toast.success(action === "check_in" ? "Clocked in" : "Clocked out");
    window.dispatchEvent(new Event("hrms:punch"));
    setConfirmEarly(false);
    load();
  }

  const a = punch?.attendance;
  const inAt = a?.check_in ? new Date(a.check_in) : null;
  // Must stay till the later of 9 hours from check-in and the shift end (6:45 pm): coming in early doesn't mean leaving early.
  const shiftEndAt = inAt && punch?.shift?.end_time ? new Date(`${inAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T${punch.shift.end_time.slice(0, 5)}:00+05:30`) : null;
  const nineH = inAt ? new Date(inAt.getTime() + (punch?.shift?.full_day_threshold_minutes || 540) * 60000) : null;
  const outBy = nineH && shiftEndAt && shiftEndAt > nineH ? shiftEndAt : nineH;
  const need = inAt && outBy ? Math.round((outBy.getTime() - inAt.getTime()) / 60000) : (punch?.shift?.full_day_threshold_minutes || 540);
  const inside = inAt && now ? Math.max(0, ((a?.check_out ? new Date(a.check_out) : now).getTime() - inAt.getTime()) / 60000) : 0;
  const left = need - inside;
  // Came in after the grace time: already a half day, so only warn when leaving would make it absent.
  const halfMin = punch?.shift?.half_day_threshold_minutes ?? 270;
  const warnOut = a?.status === "half_day" ? inside < halfMin : left > 0;
  // A half day can leave when the shift ends (6:45 pm).
  const halfOut = a?.status === "half_day" && punch?.shift?.end_time && a?.check_in
    ? new Date(`${new Date(a.check_in).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T${punch.shift.end_time.slice(0, 5)}:00+05:30`) : null;

  const btn = "h-11 min-w-36 rounded-xl px-5 text-sm font-semibold shadow-sm";
  // Before clocking in, show when they would leave if they clocked in now.
  const previewOut = now ? new Date(now.getTime() + need * 60000) : null;
  const done = !!a?.check_out;

  return (
    <section className="relative isolate overflow-hidden rounded-2xl bg-white/70 p-5 shadow-[0_6px_24px_rgb(15_23_42/0.06)] backdrop-blur-xl dark:bg-white/5 sm:p-6">
      {/* soft colour behind the glass */}
      <div aria-hidden className="pointer-events-none absolute -left-10 -top-16 -z-10 h-48 w-48 rounded-full bg-violet-200/30 blur-3xl dark:bg-violet-500/10" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 right-10 -z-10 h-52 w-52 rounded-full bg-slate-200/50 blur-3xl dark:bg-slate-500/10" />

      {/* Small line: date, live time, shift */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span suppressHydrationWarning>{now ? now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) : ""}</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2.5 py-1 font-medium tabular-nums text-foreground shadow-sm dark:bg-white/10" suppressHydrationWarning>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{now ? clock(now) : "--:--:--"}
        </span>
        {punch?.shift && <span>{punch.shift.name} shift</span>}
        {inAt && !done && (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-700 ring-1 ring-amber-200/70 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/20">
            <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-amber-500" /></span>
            Not clocked out yet
          </span>
        )}
        {done && (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />Clocked out
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        {/* The two times that matter */}
        <div className="flex min-w-0 items-start gap-3 sm:gap-6">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Clocked in</p>
            <p className="mt-1 whitespace-nowrap text-[1.7rem] font-semibold tabular-nums tracking-tight sm:text-[2.5rem]">{inAt ? fmtTime(a!.check_in) : "--:--"}</p>
            {inAt && punchSource(a, "in") && <p className="mt-1 text-xs text-muted-foreground">via {staffSourceLabel(punchSource(a, "in"))}</p>}
          </div>
          <ArrowRight className="mt-8 sm:mt-9 h-4 w-4 shrink-0 text-slate-300" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Clocked out</p>
            <p className="mt-1 whitespace-nowrap text-[1.7rem] font-semibold tabular-nums tracking-tight sm:text-[2.5rem]">
              {done ? fmtTime(a!.check_out) : "--:--"}
            </p>
            {done && punchSource(a, "out") && <p className="mt-1 text-xs text-muted-foreground">via {staffSourceLabel(punchSource(a, "out"))}</p>}
            {!done && (outBy || previewOut) && (
              <p className="mt-1 text-xs text-muted-foreground">
                {halfOut ? "Half day: you can leave at" : "Estimated clock-out"} <span className="font-semibold text-[#4338ca] dark:text-indigo-300 tabular-nums">{fmtTime((halfOut ?? outBy ?? previewOut)!.toISOString())}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 sm:items-end">
          {punch === null ? (
            <Button disabled className={cn(btn, "bg-white/70 text-foreground")}><Loader2 className="h-4 w-4 animate-spin" /></Button>
          ) : !a?.check_in ? (
            <Button onClick={() => act("check_in")} disabled={busy} className={cn(btn, "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900")}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <LogIn className="mr-1.5 h-4 w-4" />}Clock in
            </Button>
          ) : !done ? (
            <Button onClick={() => (warnOut ? setConfirmEarly(true) : act("check_out"))} disabled={busy}
              className={cn(btn, left > 0 ? "bg-white/80 text-foreground hover:bg-white dark:bg-white/10" : "bg-emerald-600 text-white hover:bg-emerald-700")}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <LogOut className="mr-1.5 h-4 w-4" />}Clock out
            </Button>
          ) : (
            <Button disabled className={cn(btn, "bg-emerald-500/15 text-emerald-700 disabled:opacity-100 dark:text-emerald-300")}><CheckCircle2 className="mr-1.5 h-4 w-4" />Done for today</Button>
          )}
          {!a?.check_in && punch && <p className="text-xs text-muted-foreground">{isPhone() ? "Your live location is needed to clock in." : "Your location is saved when you clock in."}</p>}
        </div>
      </div>

      {outBy && (
        <EarlyClockOut open={confirmEarly} onOpenChange={setConfirmEarly} outBy={outBy} minutesLeft={left} fullMinutes={need} halfMinutes={punch?.shift?.half_day_threshold_minutes ?? undefined} busy={busy}
          onConfirm={(reason) => act("check_out", reason)} />
      )}

      {inAt && (
        <div className="mt-5">
          <div className="h-2 overflow-hidden rounded-full bg-white/70 dark:bg-white/10">
            <div className={cn("h-full rounded-full bg-gradient-to-r transition-all", left > 0 && !done ? "from-indigo-400 to-indigo-500" : "from-emerald-500 to-emerald-500")}
              style={{ width: `${Math.min(100, (inside / need) * 100)}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span><span className="font-semibold tabular-nums text-foreground">{hm(inside)}</span> in office</span>
            {done ? null : left > 0 ? (
              <span><span className="font-semibold tabular-nums text-foreground">{hm(left)}</span> left · leaving earlier makes today a half day</span>
            ) : (
              <span className="font-medium text-emerald-700">9 hours done. You can leave.</span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function HrmsHomePage() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const helpdesk = useFeature(hrmsFeatureKey("helpdesk"));
  const compOff = useFeature(hrmsFeatureKey("comp_off"));

  // Loaded again when a notification arrives, so new requests show up by themselves.
  useEffect(() => {
    const load = () => fetch("/api/hrms/home").then(async (r) => {
      const json = await r.json();
      if (!r.ok) setError(json.error ?? "Failed to load");
      else setData(json);
    }).catch(() => setError("Could not load. Check your connection and refresh."));
    load();
    window.addEventListener("vv:notification", load);
    return () => window.removeEventListener("vv:notification", load);
  }, []);

  if (error) return <p className="text-sm text-muted-foreground py-12 text-center">{error}</p>;
  if (!data) return <div className="flex justify-center py-24"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  const firstName = data.me?.name.split(" ")[0] ?? "there";
  const waiting: [string, number, string][] = data.stats ? ([
    ["New joiners to review", data.stats.pending_joiners ?? 0, "/dashboard/hrms/employees/new"],
    ["Leave requests", data.pending_approvals, "/dashboard/hrms/leaves"],
    ["Attendance corrections", data.stats.pending_corrections, "/dashboard/hrms/attendance?tab=corrections"],
    ["Reasons for late or half days", data.stats.pending_reasons ?? 0, "/dashboard/hrms/attendance?tab=team"],
    ["Expense claims", data.stats.pending_expenses, "/dashboard/hrms/expenses"],
    ...(compOff ? [["Comp-off requests", data.stats.pending_comp_offs, "/dashboard/hrms/comp-off"] as [string, number, string]] : []),
    ["Resignations", data.stats.pending_exits, "/dashboard/hrms/exits"],
    ["Open tickets", data.stats.open_tickets ?? 0, "/dashboard/hrms/helpdesk"],
  ] as [string, number, string][]).filter(([, n]) => n > 0) : [];
  const teamOff = data.on_leave_today.filter((p) => p.in_my_team);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {data.me && !data.head && <ClockCard />}
      {data.stats && <ScannerAlert />}
      {!!data.probation_due?.length && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
          <p className="text-sm font-semibold text-amber-900">Probation has ended: make them permanent?</p>
          {data.probation_due.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-amber-900">
              <span>{p.name}{p.designation ? ` · ${p.designation}` : ""} · ended {new Date(p.end + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
              <Link href={`/dashboard/hrms/employees/${p.id}?status=1`} className="inline-flex h-7 shrink-0 items-center justify-center rounded-md bg-amber-600 px-3 text-xs leading-none font-medium text-white hover:bg-amber-700">Decide</Link>
            </div>
          ))}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{fmtWeekday(data.today)}</p>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight sm:text-2xl" suppressHydrationWarning>{greeting()}, {firstName}</h1>
          {data.me && (
            <p className="text-sm text-muted-foreground mt-1">
              {[data.me.designation, data.me.department].filter(Boolean).join(" · ")}
              {data.me.manager && <> · Reports to {data.me.manager.name}</>}
            </p>
          )}
        </div>
        {/* The CEOs don't apply or claim: they decide other people's requests. */}
        {!data.head && <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button size="sm" asChild><Link href="/dashboard/hrms/leaves/apply"><CalendarPlus className="h-4 w-4 mr-1.5" />Apply leave</Link></Button>
          <Button size="sm" variant="outline" asChild><Link href="/dashboard/hrms/expenses"><Receipt className="h-4 w-4 mr-1.5" />Claim expense</Link></Button>
          {helpdesk && <Button size="sm" variant="outline" asChild><Link href="/dashboard/hrms/helpdesk"><LifeBuoy className="h-4 w-4 mr-1.5" />Raise ticket</Link></Button>}
        </div>}
      </div>

      {!data.me && (
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Your login isn&apos;t linked to an employee record yet, so attendance and leave are unavailable.
          {data.is_hr ? " Add yourself under Employees." : " Please ask HR to add you."}
        </div>
      )}

      {/* First-time set-up: disappears once every step is done */}
      {data.setup && data.setup.some((x) => !x.done) && (
        <section className="rounded-xl border bg-card shadow-sm">
          <header className="border-b px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Finish setting up HRMS</h2>
              <p className="text-xs font-medium text-muted-foreground">{data.setup.filter((x) => x.done).length} of {data.setup.length} done</p>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
              <div className="h-full rounded-full bg-indigo-400" style={{ width: `${(data.setup.filter((x) => x.done).length / data.setup.length) * 100}%` }} />
            </div>
          </header>
          <div className="grid grid-cols-2 lg:grid-cols-5">
            {data.setup.map((x) => (
              <Link key={x.label} href={x.href} className="flex min-w-0 items-start gap-2.5 p-3 transition-colors hover:bg-muted/50 sm:p-4">
                {x.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> : <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />}
                <span className="min-w-0"><span className={cn("block text-[13px] font-medium leading-snug sm:text-sm", x.done && "text-muted-foreground")}>{x.label}</span><span className="block text-[11px] leading-snug text-muted-foreground sm:text-xs">{x.done ? "Done" : x.desc}</span></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* HR: what is waiting, then today's numbers. Every item opens the right list. */}
      {data.stats && (
        <>
          <section className="rounded-xl border bg-card shadow-sm">
            <header className="flex h-12 items-center border-b px-4"><h2 className="flex items-center gap-2.5 text-sm font-semibold"><span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", TONES.rose)}><Inbox className="h-3.5 w-3.5" /></span>Waiting for you</h2></header>
            {waiting.length === 0 ? <Empty>Nothing is waiting. You&apos;re all caught up.</Empty> : (
              <div className="divide-y">
                {waiting.map(([label, n, href]) => (
                  <Link key={label} href={href} className="flex items-center justify-between px-4 py-3 text-sm transition-colors hover:bg-muted/50">
                    <span>{label}</span>
                    <span className="flex items-center gap-3"><span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium tabular-nums text-rose-600">{n}</span><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" /></span>
                  </Link>
                ))}
              </div>
            )}
          </section>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {([
              ["People", data.stats.headcount, "/dashboard/hrms/employees", Users, "violet"],
              ["Present today", data.stats.present_today, "/dashboard/hrms/attendance?tab=dashboard", CheckCircle2, "emerald"],
              ["On leave today", data.stats.on_leave_today, "/dashboard/hrms/leaves", Plane, "amber"],
              ["Joined this month", data.stats.new_this_month, "/dashboard/hrms/employees", UserPlus, "sky"],
            ] as [string, number, string, React.ElementType, Tone][]).map(([label, value, href, Icon, tone]) => (
              <Link key={label} href={href} className="flex min-w-0 items-center gap-2.5 rounded-xl border bg-card p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:gap-3 sm:p-4">
                <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10", TONES[tone])}><Icon className="h-4 w-4" /></span>
                <span className="min-w-0"><span className="block text-[11px] leading-tight text-muted-foreground sm:text-xs">{label}</span><span className="block text-xl font-semibold tabular-nums leading-tight sm:text-2xl">{value}</span></span>
              </Link>
            ))}
          </div>
        </>
      )}

      {!data.stats && data.pending_approvals > 0 && (
        <Link href="/dashboard/hrms/leaves" className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 text-sm hover:bg-muted/50">
          <span className="flex items-center gap-2"><Inbox className="h-4 w-4 text-muted-foreground" />{data.pending_approvals} leave request(s) from your team need your approval</span>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Left column */}
        <div className="space-y-4 lg:col-span-2">
          {data.me && !data.head && (
            <div>
              <section className="rounded-xl border bg-card shadow-sm">
                <header className="flex items-center justify-between px-4 h-12 border-b">
                  <h2 className="flex items-center gap-2.5 text-sm font-semibold"><span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", TONES.emerald)}><CalendarDays className="h-3.5 w-3.5" /></span>Leave balance</h2>
                  <Link href="/dashboard/hrms/leaves" className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground">View all</Link>
                </header>
                {homeLeaves(data.leave_balances).length === 0 ? (
                  <Empty>No leave allocated yet.</Empty>
                ) : (
                  <div className={cn("grid grid-cols-2 gap-2 p-2 sm:gap-3 sm:p-3", homeLeaves(data.leave_balances).length > 3 ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
                    {homeLeaves(data.leave_balances).map((b, i) => {
                      const bar = ["from-emerald-400 to-emerald-500", "from-indigo-300 to-indigo-400", "from-amber-300 to-amber-400", "from-pink-300 to-pink-400"][i % 4];
                      return (
                        <div key={b.leave_type_id} className="min-w-0 rounded-lg bg-muted/40 p-2.5 sm:p-3">
                          <p className="text-xs text-muted-foreground truncate">{/menstrual/i.test(b.name) ? "ML" : b.name}</p>
                          <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5"><span className="text-xl font-semibold tabular-nums sm:text-2xl">{b.available}</span><span className="text-xs font-medium text-emerald-700 sm:text-sm dark:text-emerald-400">available</span></p>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className={cn("h-full rounded-full bg-gradient-to-r", bar)} style={{ width: b.available > 0 ? "100%" : "0%" }} />
                          </div>
                          <p className="mt-1 truncate text-[11px] text-muted-foreground sm:text-xs">{b.used} used {b.period === "cycle" ? "this month" : "this year"}</p>
                          {b.pending > 0 && <p className="text-xs text-amber-600 mt-1">{b.pending} pending</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          <Section title="Announcements" icon={Megaphone} tone="indigo"
            action={<Link href="/dashboard/hrms/announcements" className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground">View all</Link>}>
            {data.announcements.length === 0 ? <Empty>No announcements.</Empty> : data.announcements.map((a) => (
              <article key={a.id} className="px-2 py-2.5 border-b last:border-0">
                <p className="text-sm font-medium">{a.pinned && <FontAwesomeIcon icon={faThumbtack} className="mr-1.5 h-3 w-3 text-muted-foreground" />}{a.title}</p>
                <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5 whitespace-pre-wrap">{a.body}</p>
                <p className="text-xs text-muted-foreground mt-1 capitalize">{a.category} · {fmtDay(a.created_at.slice(0, 10))}</p>
              </article>
            ))}
          </Section>

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Section title={`Off today · ${data.on_leave_today.length}`} icon={Plane} tone="amber">
              {data.on_leave_today.length === 0 ? <Empty>Everyone&apos;s in today.</Empty> : data.on_leave_today.map((p) => (
                <PersonRow key={p.id} p={p}
                  meta={`${p.leave_type}${p.half_day ? " · half day" : ""}${p.until !== data.today ? ` · back after ${fmtDay(p.until)}` : ""}`}
                  right={p.in_my_team ? "Team" : undefined} />
              ))}
            </Section>

            <Section title="My team" icon={Users} tone="violet">
              {data.team.length === 0 ? <Empty>No team members linked yet.</Empty> : data.team.map((p) => (
                <PersonRow key={p.id} p={p} right={p.on_leave ? "On leave" : p.is_manager ? "Manager" : undefined} />
              ))}
              {teamOff.length > 0 && <p className="px-2 pt-2 text-xs text-muted-foreground">{teamOff.length} of your team are off today</p>}
            </Section>
          </div>

          {data.my_leaves.length > 0 && (
            <Section title="My recent leave" icon={CalendarDays} tone="emerald">
              {data.my_leaves.map((l) => (
                <div key={l.id} className="flex items-center justify-between px-2 py-2 text-sm border-b last:border-0">
                  <span>{l.hr_leave_types?.name ?? "Leave"} <span className="text-muted-foreground">· {fmtDay(l.from_date)}{l.to_date !== l.from_date && ` – ${fmtDay(l.to_date)}`} · {Number(l.days_count)}d</span></span>
                  <span className="text-xs text-muted-foreground capitalize">{l.status.replace(/_l\d/, "").replace("_", " ")}</span>
                </div>
              ))}
            </Section>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-4">
          <Section title="Birthdays" icon={Cake} tone="rose">
            {data.birthdays.length === 0 ? <Empty>No birthdays this week.</Empty> : data.birthdays.map((p) => (
              <PersonRow key={p.id} p={p} right={whenLabel(p.in_days)} />
            ))}
          </Section>

          <Section title="Work anniversaries" icon={PartyPopper} tone="amber">
            {data.anniversaries.length === 0 ? <Empty>None this week.</Empty> : data.anniversaries.map((p) => (
              <PersonRow key={p.id} p={p} meta={`${p.years} year${p.years > 1 ? "s" : ""} at the company`} right={whenLabel(p.in_days)} />
            ))}
          </Section>

          <Section title="New joiners" icon={UserPlus} tone="sky">
            {data.new_joiners.length === 0 ? <Empty>No one joined in the last 30 days.</Empty> : data.new_joiners.map((p) => (
              <PersonRow key={p.id} p={p} right={fmtDay(p.joined)} />
            ))}
          </Section>

          <Section title="Upcoming holidays" icon={CalendarDays}>
            {data.holidays.length === 0 ? <Empty>No upcoming holidays.</Empty> : data.holidays.map((h) => (
              <div key={h.date + h.name} className="flex items-center justify-between px-2 py-1.5 text-sm">
                <span>{h.name}</span>
                <span className="text-xs text-muted-foreground">{fmtWeekday(h.date)}</span>
              </div>
            ))}
          </Section>
        </div>
      </div>
    </div>
  );
}

/** The leave people use most, in this order: Casual, Sick, Paid, and Menstrual (women only; men never get it). */
const HOME_LEAVES = [/^casual/i, /^sick/i, /^paid/i, /^menstrual/i];
function homeLeaves<T extends { name: string }>(all: T[]): T[] {
  return HOME_LEAVES.map((re) => all.find((b) => re.test(b.name))).filter((b): b is T => !!b);
}
