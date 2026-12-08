"use client";

import { useEffect, useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faStopwatch } from "@fortawesome/free-solid-svg-icons";
import { TIMED_STAGES, duration, stageDot, stageLabel, type Stage, type TimeReport, type TimeRow } from "../lib/status-time";
import { cn } from "@/lib/utils";

const PAGE = 25;
const GROUPS = [["people", "Person"], ["brands", "Brand"], ["types", "Type"]] as const;
type Sort = Stage | "total" | "current";
const Dot = ({ s }: { s: Stage }) => <span className={cn("inline-block h-2 w-2 shrink-0 rounded-full", stageDot(s))} />;

/** Reports: how long tasks stay in each status (CEO only). `version` changes when the page's Refresh is clicked. */
export function StatusTimeReport({ days, team, version }: { days: string; team: string; version: number }) {
  const [data, setData] = useState<TimeReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState<(typeof GROUPS)[number][0]>("people");
  const [find, setFind] = useState("");
  const [only, setOnly] = useState<Stage | "open" | "all">("open");
  const [sort, setSort] = useState<Sort>("current");
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    let gone = false;
    fetch(`/api/tasks/reports/time?days=${days}${team !== "all" ? `&team=${team}` : ""}`, { cache: "no-store" }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (gone) return;
      if (r.ok) { setData(j); setError(null); } else setError(j.error ?? "Could not load the time report");
    }).catch(() => { if (!gone) setError("Could not load the time report"); });
    return () => { gone = true; };
  }, [days, team, version]);
  useEffect(() => { setShown(PAGE); }, [find, only, sort, data]);

  const now = data ? Date.parse(data.now) : 0;
  const rows = useMemo(() => {
    const q = find.trim().toLowerCase();
    const size = (r: TimeRow) => (sort === "total" ? r.total : sort === "current" ? (r.stage === "done" ? -1 : now - Date.parse(r.since)) : r.times[sort]?.ms ?? -1);
    return (data?.rows ?? [])
      .filter((r) => (only === "all" || (only === "open" ? r.stage !== "done" : r.stage === only))
        && (!q || [r.title, r.code, r.brand?.name, ...r.people].some((x) => x?.toLowerCase().includes(q))))
      .sort((a, b) => size(b) - size(a));
  }, [data, find, only, sort, now]);

  const head = (s: Sort, label: string) => (
    <th key={s} className="px-3 py-1 text-right font-medium" aria-sort={sort === s ? "descending" : undefined}>
      <button type="button" title="Longest first" onClick={() => setSort(s)} className={cn("whitespace-nowrap hover:text-foreground", sort === s && "font-semibold text-primary")}>{label}</button>
    </th>
  );
  const max = Math.max(1, ...(data?.stages ?? []).map((s) => s.avg ?? 0));
  const averages = data?.[group] ?? [];
  return (
    <section className="rounded-xl border bg-card p-4" aria-label="Time in each status">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><FontAwesomeIcon icon={faStopwatch} className="h-3.5 w-3.5 text-primary" />Time in each status</h2>
      <p className="mb-4 mt-0.5 text-xs text-muted-foreground">Counted around the clock, nights and weekends included. Counting started on 8 December.</p>
      {error ? <p className="py-6 text-center text-sm text-muted-foreground">{error}</p> : !data ? <div className="h-40 animate-pulse rounded-lg bg-muted/60" /> : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {data.stages.map((s) => (
              <div key={s.stage} className="rounded-lg border p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Dot s={s.stage} />{stageLabel(s.stage)}</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">{s.avg === null ? "-" : duration(s.avg)}</p>
                <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${((s.avg ?? 0) / max) * 100}%`, background: "var(--s1)" }} /></div>
                <p className="text-[11px] text-muted-foreground">{s.tasks ? `Average of ${s.tasks}, longest ${duration(s.longest!)}` : "No average yet"}</p>
                <p className="text-[11px] text-muted-foreground">{s.open} there now</p>
              </div>
            ))}
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Created to completed</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{data.complete.avg === null ? "-" : duration(data.complete.avg)}</p>
              <p className="mt-1.5 text-[11px] text-muted-foreground">Average of {data.complete.tasks} completed in {days} days, Bordio tasks included</p>
            </div>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h3 className="text-[13px] font-semibold">Average time per task, by</h3>
              <div className="flex rounded-full bg-muted p-1">
                {GROUPS.map(([g, label]) => (
                  <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)} style={{ minHeight: 28 }}
                    className={cn("rounded-full px-3 py-1 text-xs font-medium", group === g ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>{label}</button>
                ))}
              </div>
            </div>
            {averages.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Fills in as tasks move from one status to the next.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-2 pr-3 text-left font-medium">{GROUPS.find(([g]) => g === group)![1]}</th>
                      {TIMED_STAGES.map((s) => <th key={s} className="whitespace-nowrap px-3 py-2 text-right font-medium">{stageLabel(s)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {averages.map((a, i) => (
                      <tr key={i} className="border-b last:border-0">
                        <td className="py-2 pr-3 font-medium">{a.name}</td>
                        {TIMED_STAGES.map((s) => {
                          const x = a.stages[s];
                          return <td key={s} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{x ? <>{duration(x.avg)} <span className="text-[11px] text-muted-foreground">({x.tasks})</span></> : <span className="text-muted-foreground">-</span>}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-[11px] text-muted-foreground">Uses tasks that have left a status in the chosen days; the number of tasks is in brackets. A task with several people counts for each of them.</p>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="mr-1 text-[13px] font-semibold">Every task</h3>
              <select aria-label="Which tasks" value={only} onChange={(e) => setOnly(e.target.value as typeof only)} className="h-8 rounded-md border bg-background px-2 text-xs">
                <option value="open">Open tasks</option>
                {TIMED_STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)} now</option>)}
                <option value="done">Completed in {days} days</option>
                <option value="all">All</option>
              </select>
              <label className="relative">
                <FontAwesomeIcon icon={faMagnifyingGlass} className="absolute left-2.5 top-2.5 h-3 w-3 text-muted-foreground" />
                <input aria-label="Search tasks, brands or people" placeholder="Task, brand or person" value={find} onChange={(e) => setFind(e.target.value)} className="h-8 w-52 rounded-md border bg-background pl-7 pr-2 text-xs" />
              </label>
              <span className="text-xs text-muted-foreground">{rows.length} task{rows.length === 1 ? "" : "s"}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-1 pr-3 text-left font-medium">Task</th>
                    {head("current", "Now in")}
                    {TIMED_STAGES.map((s) => head(s, stageLabel(s)))}
                    {head("total", "Total")}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown).map((r) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/40">
                      <td className="max-w-[280px] py-2 pr-3">
                        <a href={`/dashboard/actions/tasks?task=${r.id}`} className="block truncate font-medium hover:underline" style={{ minHeight: 0 }}>{r.title}</a>
                        <span className="block truncate text-xs text-muted-foreground">{[r.code, r.brand?.name, r.people.join(", ")].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <span className="inline-flex items-center gap-1.5"><Dot s={r.stage} />{stageLabel(r.stage)}</span>
                        {r.stage !== "done" && <span className="block text-xs tabular-nums text-muted-foreground">for {duration(now - Date.parse(r.since))}{r.since_partial ? "+" : ""}</span>}
                      </td>
                      {TIMED_STAGES.map((s) => {
                        const x = r.times[s];
                        return <td key={s} className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", !x && "text-muted-foreground")}>{x ? `${duration(x.ms)}${x.partial ? "+" : ""}` : "-"}</td>;
                      })}
                      <td className="whitespace-nowrap py-2 pl-3 text-right font-semibold tabular-nums">{duration(r.total)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={TIMED_STAGES.length + 3} className="py-6 text-center text-muted-foreground">No tasks here</td></tr>}
                </tbody>
              </table>
            </div>
            {rows.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-1 text-xs font-medium text-primary hover:underline">Show more ({rows.length - shown})</button>}
            <p className="mt-2 text-[11px] text-muted-foreground">Click a heading to sort, longest first. + means the task was already in that status before counting started.</p>
          </div>
        </div>
      )}
    </section>
  );
}
