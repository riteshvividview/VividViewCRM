"use client";

import { useEffect, useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { cn } from "@/lib/utils";

type Holiday = { date: string; name: string };
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/**
 * Pick the leave dates on a month calendar: the first click is the start, the second the end.
 * Sundays, 2nd and 4th Saturdays and holidays are greyed (they don't count as leave days).
 */
export function LeaveCalendar({ from, to, min, onChange }: {
  from: string; to: string; min?: string; onChange: (from: string, to: string) => void;
}) {
  const start = from || new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const [view, setView] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [hover, setHover] = useState("");

  // Follow the dates typed in the boxes.
  useEffect(() => { if (from) setView({ y: Number(from.slice(0, 4)), m: Number(from.slice(5, 7)) - 1 }); }, [from]);

  useEffect(() => {
    const first = iso(view.y, view.m, 1), last = iso(view.y, view.m, new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate());
    fetch(`/api/hrms/attendance/holidays?from=${first}&to=${last}`).then((r): Promise<{ holidays?: unknown[] }> => (r.ok ? r.json() : Promise.resolve({})))
      .then((j) => setHolidays(((j.holidays ?? []) as { date: string; name: string; holiday_type?: string }[])
        .filter((h) => h.holiday_type !== "optional").map((h) => ({ date: String(h.date).slice(0, 10), name: h.name }))))
      .catch(() => setHolidays([]));
  }, [view]);

  const cells = useMemo(() => {
    const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7;
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  }, [view]);

  const end = to || (from && hover && hover >= from ? hover : from);
  function pick(d: string) {
    if (!from || (from && to) || d < from) onChange(d, "");
    else onChange(from, d);
  }
  const move = (by: number) => setView((v) => { const m = v.m + by; return { y: v.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }; });
  const title = new Date(Date.UTC(view.y, view.m, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={() => move(-1)} aria-label="Previous month" className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted">
          <FontAwesomeIcon icon={faChevronLeft} className="h-3 w-3" />
        </button>
        <p className="text-sm font-semibold">{title}</p>
        <button type="button" onClick={() => move(1)} aria-label="Next month" className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted">
          <FontAwesomeIcon icon={faChevronRight} className="h-3 w-3" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
        {WEEK.map((w) => <span key={w} className="py-1">{w}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1" onMouseLeave={() => setHover("")}>
        {cells.map((n, i) => {
          if (!n) return <span key={`x${i}`} />;
          const d = iso(view.y, view.m, n);
          const dow = (i % 7) + 1; // 1 Mon … 7 Sun
          const holiday = holidays.find((h) => h.date === d);
          const off = dow === 7 || (dow === 6 && [2, 4].includes(Math.ceil(n / 7))) || !!holiday;
          const blocked = !!min && d < min;
          const edge = d === from || d === end;
          const inside = !!from && !!end && d > from && d < end;
          return (
            <button key={d} type="button" disabled={blocked} title={holiday?.name ?? (off ? "Day off" : undefined)}
              onClick={() => pick(d)} onMouseEnter={() => setHover(d)}
              className={cn(
                "relative flex h-9 items-center justify-center rounded-lg text-sm tabular-nums transition-colors",
                blocked ? "cursor-not-allowed text-muted-foreground/40" : "hover:bg-indigo-50 dark:hover:bg-indigo-500/10",
                off && !edge && !inside && !blocked && "text-muted-foreground/70",
                inside && "rounded-none bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-100",
                edge && "bg-indigo-600 font-semibold text-white hover:bg-indigo-600",
              )}>
              {n}
              {holiday && <span className={cn("absolute bottom-1 h-1 w-1 rounded-full", edge ? "bg-white" : "bg-pink-500")} />}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-indigo-600" />Selected</span>
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-pink-500" />Holiday</span>
        <span>Grey: day off, not counted</span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{!from ? "Click the first day of your leave." : !to ? "Now click the last day (or the same day for one day)." : "Click any day to start again."}</p>
    </div>
  );
}
