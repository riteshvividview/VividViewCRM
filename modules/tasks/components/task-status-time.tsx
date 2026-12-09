"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown, faCircleCheck, faCirclePlus, faStopwatch } from "@fortawesome/free-solid-svg-icons";
import { dateLocale } from "@/lib/user-prefs";
import { TIMED_STAGES, duration, stageDot, stageLabel, stageTotals, stayMs, type StageStay } from "../lib/status-time";
import { cn } from "@/lib/utils";

const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

interface Made { created_at?: string; created_by?: string | null; completed_at?: string | null; completed_by?: string | null }

/** How long the task has been in each status, in the open task. Shown to the CEO only (the server refuses anyone else). */
export function TaskStatusTime({ taskId, refreshKey }: { taskId: string; refreshKey: string }) {
  const [data, setData] = useState<{ stays: StageStay[]; skew: number; made: Made } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Again whenever the status changes, also when someone else moves it.
  useEffect(() => {
    let gone = false;
    fetch(`/api/tasks/${taskId}/status-time`, { cache: "no-store" }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (gone) return;
      if (!r.ok) { setError(j.error ?? "Could not load the times"); return; }
      setError(null);
      setNow(Date.now());
      setData({ stays: j.stays, skew: Date.parse(j.now) - Date.now(), made: j });
    }).catch(() => { if (!gone) setError("Could not load the times"); });
    return () => { gone = true; };
  }, [taskId, refreshKey]);
  // The running time goes on by itself, without asking the server.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  const at = now + (data?.skew ?? 0);
  const stays = data?.stays ?? [];
  const totals = stageTotals(stays, at);
  const current = stays.find((s) => !s.left_at);
  return (
    <section className="border-t px-4 py-4 sm:px-6" aria-label="Time in each status">
      <div className="mb-2.5 flex items-center gap-2 text-sm font-medium">
        <FontAwesomeIcon icon={faStopwatch} className="h-3.5 w-3.5 text-muted-foreground" />Time in each status
        <span className="text-xs font-normal text-muted-foreground">Only admins can see this</span>
      </div>
      {error ? <p className="text-[13px] text-muted-foreground">{error}</p> : !data ? <div className="h-14 animate-pulse rounded-lg bg-muted/60" /> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TIMED_STAGES.filter((s) => s !== "on_hold" || totals.on_hold).map((s) => {
              const t = totals[s], here = current?.status === s;
              return (
                <div key={s} className={cn("rounded-lg border px-2.5 py-2", here && "border-primary/50 bg-primary/5")}>
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", stageDot(s))} /><span className="truncate">{stageLabel(s)}</span>
                    {here && <span className="ml-auto font-medium text-primary">Now</span>}
                  </p>
                  <p className={cn("mt-0.5 text-[13px] font-semibold tabular-nums", !t && "font-normal text-muted-foreground")}>{t ? `${duration(t.ms)}${t.partial ? "+" : ""}` : "-"}</p>
                </div>
              );
            })}
          </div>
          <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            {data.made.created_at && <p><FontAwesomeIcon icon={faCirclePlus} className="mr-1.5 h-3 w-3 text-primary" />Created {when(data.made.created_at)}{data.made.created_by ? <> by <b className="font-medium text-foreground">{data.made.created_by}</b></> : ""}</p>}
            {current?.status === "done" && <p><FontAwesomeIcon icon={faCircleCheck} className="mr-1.5 h-3 w-3 text-emerald-500" />Completed {when(data.made.completed_at ?? current.entered_at)}{data.made.completed_by ? <> by <b className="font-medium text-foreground">{data.made.completed_by}</b></> : ""}</p>}
          </div>
          {stays.some((s) => s.partial) && <p className="mt-2 text-xs text-muted-foreground">+ means it was already in that status before counting started on 8 December.</p>}
          {stays.length > 0 && (
            <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="mt-1 flex items-center gap-1.5 text-xs font-medium text-primary hover:underline" style={{ minHeight: 28 }}>
              <FontAwesomeIcon icon={faChevronDown} className={cn("h-2.5 w-2.5 transition-transform", !all && "-rotate-90")} />{all ? "Hide history" : "Show every change"}
            </button>
          )}
          {all && (
            <ol className="mt-1 space-y-1.5 text-[12.5px]">
              {stays.map((s, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-2">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", stageDot(s.status))} />
                  <span className="w-28 font-medium">{stageLabel(s.status)}</span>
                  <span className="text-muted-foreground">{s.partial ? "before " : ""}{when(s.entered_at)}{s.left_at ? ` to ${when(s.left_at)}` : s.status === "done" ? "" : " to now"}</span>
                  {!(s.status === "done" && !s.left_at) && <span className="ml-auto font-medium tabular-nums">{duration(stayMs(s, at))}{s.partial ? "+" : ""}</span>}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
