"use client";

import { useHrmsLive } from "@/components/hrms/hrms-live";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, Home, LogIn, LogOut, X } from "@/components/shared/fa-icons";
import { cn } from "@/lib/utils";

interface Today {
  id: string; check_in: string; in_via: string; leave_at: string; half_day: boolean; full_day_at: string;
  check_out: string | null; out_via: string | null; go_home: boolean;
}
type Kind = "in" | "out" | "home";

const t12 = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const hm = (min: number) => `${Math.floor(min / 60)}h ${String(Math.max(0, Math.round(min % 60))).padStart(2, "0")}m`;
const LEAVE_LINES = ["Leave now, or stay up forever 😴"];
/** How long after logging out the logout popup can still appear. */
const OUT_FRESH_MS = 60 * 60_000;
const seenKey = (id: string, k: Kind) => `vivi-att:${id}:${k}`;
const seen = (id: string, k: Kind) => { try { return !!localStorage.getItem(seenKey(id, k)); } catch { return true; } };
const markSeen = (id: string, k: Kind) => { try { localStorage.setItem(seenKey(id, k), "1"); } catch {} };

/**
 * While the app is open, asks the server once a minute (and right after a punch) about today's attendance,
 * then shows a big popup at the top, once each: logged in (scanner or app), logged out, and time to go home.
 * Also lets the server send the "new leave this month" notice.
 */
export function AttendanceNudges() {
  const [pop, setPop] = useState<{ kind: Kind; day: Today; line: string } | null>(null);
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef(pop); current.current = pop;

  const close = useCallback(() => {
    setShown(false);
    setTimeout(() => setPop(null), 300);
  }, []);

  const ping = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    fetch("/api/hrms/attendance/nudges", { method: "POST" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      const d = j?.popup as Today | null | undefined;
      if (!d || current.current) return;
      // Most recent news first: logged out, then time to go home, then logged in.
      // A logout popup only right after the logout: opening the app hours later shows nothing, so it isn't confusing.
      const freshOut = d.check_out && Date.now() - new Date(d.check_out).getTime() <= OUT_FRESH_MS;
      if (d.check_out && !freshOut) { markSeen(d.id, "out"); markSeen(d.id, "in"); markSeen(d.id, "home"); return; }
      const kind: Kind | null = d.check_out ? (seen(d.id, "out") ? null : "out")
        : d.go_home && !seen(d.id, "home") ? "home"
        : !seen(d.id, "in") ? "in" : null;
      if (!kind) return;
      markSeen(d.id, kind);
      if (kind === "out") { markSeen(d.id, "in"); markSeen(d.id, "home"); }
      if (kind === "home") markSeen(d.id, "in");
      setPop({ kind, day: d, line: LEAVE_LINES[Math.floor(Math.random() * LEAVE_LINES.length)] });
    }).catch(() => {});
  }, []);

  useHrmsLive(ping); // a scanner punch shows its pop-up right away
  useEffect(() => {
    ping();
    const t = setInterval(ping, 60000);
    const soon = () => setTimeout(ping, 800);
    document.addEventListener("visibilitychange", ping);
    window.addEventListener("hrms:punch", soon);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", ping); window.removeEventListener("hrms:punch", soon); };
  }, [ping]);

  useEffect(() => {
    if (!pop) return;
    const r = requestAnimationFrame(() => setShown(true));
    // "Go home" stays until they close it; the others go away on their own.
    if (pop.kind !== "home") timer.current = setTimeout(close, 12000);
    return () => { cancelAnimationFrame(r); if (timer.current) clearTimeout(timer.current); };
  }, [pop, close]);

  if (!pop) return null;
  const d = pop.day;
  const worked = d.check_out ? (new Date(d.check_out).getTime() - new Date(d.check_in).getTime()) / 60000 : 0;
  const view = {
    in: {
      icon: LogIn, accent: "bg-emerald-500", soft: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400", label: "Logged in",
      time: t12(d.check_in), title: d.half_day ? `You came in after the grace time, so today is marked as half day. You can leave at ${t12(d.leave_at)}.` : "You're in. Have a good day!",
      facts: [
        [d.half_day ? "You can leave at" : "Clock-out", t12(d.leave_at)],
        ["Punched via", d.in_via],
      ],
      tag: d.half_day ? "Half day" : null,
    },
    out: {
      icon: LogOut, accent: "bg-violet-600", soft: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300", label: "Logged out",
      time: t12(d.check_out ?? d.check_in), title: "All done for today. See you tomorrow!",
      facts: [["Worked", hm(worked)], ["Logged in", t12(d.check_in)], ["Punched via", d.out_via ?? ""]],
      tag: null,
    },
    home: {
      icon: Home, accent: "bg-amber-500", soft: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400", label: "Time to go home",
      time: t12(d.leave_at), title: pop.line,
      facts: [["Logged in", t12(d.check_in)], ["Next", "Clock out before you go"]],
      tag: null,
    },
  }[pop.kind];
  const Icon = view.icon;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4 pt-5">
      <div
        role="status"
        aria-label={view.label}
        className={cn(
          "pointer-events-auto relative w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl ring-1 ring-black/5 dark:ring-white/10 transition-all duration-300 ease-out",
          shown ? "translate-y-0 opacity-100" : "-translate-y-8 opacity-0",
        )}
      >
        <span className={cn("absolute inset-y-0 left-0 w-1.5", view.accent)} />
        <button type="button" onClick={close} aria-label="Close" className="absolute right-3 top-3 rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
        <div className="flex items-center gap-5 py-5 pl-7 pr-12">
          <span className={cn("flex h-14 w-14 shrink-0 items-center justify-center rounded-full", view.soft)}><Icon className="h-5 w-5" /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{view.label}</p>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground/80"><Clock className="h-3 w-3" />{new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</span>
              {view.tag && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">{view.tag}</span>}
            </div>
            <p className="mt-1 text-2xl font-bold leading-tight tracking-tight">{view.time}</p>
            <p className="mt-1 text-sm text-muted-foreground">{view.title}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1.5 border-t border-border bg-muted/50 py-3 pl-7 pr-5 text-sm">
          {view.facts.filter(([, v]) => v).map(([k, v]) => (
            <span key={k} className="text-muted-foreground">{k} <span className="font-semibold text-foreground">{v}</span></span>
          ))}
        </div>
      </div>
    </div>
  );
}
