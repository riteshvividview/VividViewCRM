import { STATUS_CONFIG, type TaskStatus } from "../types";

/** A stage a task can be in: its status, or on hold (counted apart, so waiting doesn't look like work). */
export type Stage = TaskStatus | "on_hold";
/** The stages whose time is counted, in board order. Done only has a finish time. */
export const TIMED_STAGES: Exclude<Stage, "done">[] = ["todo", "in_progress", "waiting", "client_changes", "on_hold"];
export const stageLabel = (s: Stage) => (s === "on_hold" ? "On hold" : STATUS_CONFIG[s]?.label ?? s);
export const stageDot = (s: Stage) => (s === "on_hold" ? "bg-orange-600" : STATUS_CONFIG[s]?.dot ?? "bg-slate-400");

/** One stay in a stage. `partial`: it was already there before the app started counting. */
export interface StageStay { status: Stage; entered_at: string; left_at: string | null; partial: boolean }

/** "45m", "3h 10m", "1d 0h 30m". */
export function duration(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60_000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  if (m < 1) return "under 1m";
  return [d ? `${d}d` : "", d || h ? `${h}h` : "", `${m % 60}m`].filter(Boolean).join(" ");
}

export const stayMs = (s: StageStay, now: number) => Math.max(0, (s.left_at ? Date.parse(s.left_at) : now) - Date.parse(s.entered_at));

type Totals = Partial<Record<Stage, { ms: number; partial: boolean }>>;
/** Total time per stage, all stays added up. */
export function stageTotals(stays: StageStay[], now: number): Totals {
  const out: Totals = {};
  for (const s of stays) {
    if (s.status === "done") continue;
    const t = (out[s.status] ??= { ms: 0, partial: false });
    t.ms += stayMs(s, now);
    t.partial ||= s.partial;
  }
  return out;
}

export interface TimeRow {
  id: string; title: string; code: string | null; brand: { name: string; color: string | null } | null; people: string[];
  stage: Stage; since: string; since_partial: boolean; times: Totals; total: number;
}
export interface Averages { name: string; stages: Partial<Record<Stage, { avg: number; tasks: number }>> }
export interface TimeReport {
  now: string;
  stages: { stage: Stage; avg: number | null; longest: number | null; tasks: number; open: number }[];
  complete: { avg: number | null; tasks: number };
  people: Averages[]; brands: Averages[]; types: Averages[]; rows: TimeRow[];
}
