import { NextResponse, type NextRequest } from "next/server";
import { adminClient, getAuthContext } from "../../_lib/helpers";
import { workspacePeople } from "../../_lib/serialize";
import { TIMED_STAGES, stageTotals, type Averages, type Stage, type StageStay, type TimeReport, type TimeRow } from "@/modules/tasks/lib/status-time";

const PAGE = 1000;
/** Every row, also past the 1000 the database hands out at a time. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] ?? null : v ?? null);

interface Row {
  id: string; title: string; number: number | null; status: string; created_at: string; completed_at: string | null; assignee_id: string | null;
  project: { name: string; color: string | null; key: string | null } | null; type: { name: string } | null; assignee_rows: { user_id: string }[] | null;
}
type Bag = Map<Stage, number[]>;
type Group = Map<string, { name: string; bag: Bag }>;
const add = (bag: Bag, s: Stage, ms: number) => { const l = bag.get(s); if (l) l.push(ms); else bag.set(s, [ms]); };
const addTo = (g: Group, key: string, name: string, s: Stage, ms: number) => {
  const x = g.get(key) ?? { name, bag: new Map() };
  g.set(key, x);
  add(x.bag, s, ms);
};
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const averages = (g: Group): Averages[] => [...g.values()].sort((a, b) => a.name.localeCompare(b.name))
  .map(({ name, bag }) => ({ name, stages: Object.fromEntries([...bag].map(([s, l]) => [s, { avg: mean(l)!, tasks: l.length }])) }));

/**
 * The CEO's "Time in each status" report. Time is counted around the clock.
 * Averages only use tasks that left a status in the chosen days and were timed there from start to end.
 */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return NextResponse.json({ error: "Not found" }, { status: 403 });
  const days = Math.min(90, Math.max(7, Number(request.nextUrl.searchParams.get("days")) || 30));
  const team = request.nextUrl.searchParams.get("team") || null;
  const admin = adminClient();

  let tasks: Row[], history: (StageStay & { task_id: string })[], people: Awaited<ReturnType<typeof workspacePeople>>;
  try {
    [tasks, history, people] = await Promise.all([
      all<Row>((a, b) => {
        const q = admin.from("tasks")
          .select("id, title, number, status, created_at, completed_at, assignee_id, project:task_projects!project_id(name, color, key), type:task_types!type_id(name), assignee_rows:task_assignees(user_id)")
          .eq("workspace_id", ctx.workspaceId).is("deleted_at", null);
        return (team ? q.eq("team_id", team) : q).order("id").range(a, b);
      }),
      all<StageStay & { task_id: string }>((a, b) => admin.from("task_status_history").select("task_id, status, entered_at, left_at, partial")
        .eq("workspace_id", ctx.workspaceId).order("id").range(a, b)),
      workspacePeople(admin, ctx.workspaceId),
    ]);
  } catch (e) {
    const missing = /task_status_history/.test(String(e));
    return NextResponse.json({ error: missing ? "Run RUN-ME-61-status-time.sql in Supabase first." : "Could not load the time report" }, { status: missing ? 503 : 500 });
  }

  const now = Date.now();
  const IST = 330 * 60_000;
  // Same days as the rest of the page: whole India days, today included.
  const from = Math.floor((now + IST) / 864e5) * 864e5 - IST - (days - 1) * 864e5;
  const staysOf = new Map<string, StageStay[]>();
  for (const h of history) { const l = staysOf.get(h.task_id); if (l) l.push(h); else staysOf.set(h.task_id, [h]); }

  const total: Bag = new Map();
  const byPerson: Group = new Map(), byBrand: Group = new Map(), byType: Group = new Map();
  const open = new Map<Stage, number>();
  const finished: number[] = [];
  const rows: TimeRow[] = [];

  for (const t of tasks) {
    const project = one(t.project), type = one(t.type);
    if (t.status === "done" && t.completed_at && Date.parse(t.completed_at) >= from) finished.push(Math.max(0, Date.parse(t.completed_at) - Date.parse(t.created_at)));
    const stays = staysOf.get(t.id) ?? [];
    const current = stays.find((s) => !s.left_at);
    if (!current) continue;
    const who = [...new Set([...(t.assignee_rows ?? []).map((a) => a.user_id), ...(t.assignee_id ? [t.assignee_id] : [])])];
    const times = stageTotals(stays, now);
    open.set(current.status, (open.get(current.status) ?? 0) + 1);

    for (const s of TIMED_STAGES) {
      const x = times[s];
      if (!x || x.partial || current.status === s) continue;
      const lastLeft = Math.max(0, ...stays.filter((y) => y.status === s && y.left_at).map((y) => Date.parse(y.left_at!)));
      if (lastLeft < from) continue;
      add(total, s, x.ms);
      for (const u of who) { const p = people.get(u); if (p) addTo(byPerson, u, p.full_name || "Someone", s, x.ms); }
      addTo(byBrand, project?.name ?? "", project?.name ?? "No brand", s, x.ms);
      addTo(byType, type?.name ?? "", type?.name ?? "No type", s, x.ms);
    }

    // Listed: open tasks, and tasks completed in these days that have any time recorded.
    const sum = Object.values(times).reduce((a, b) => a + b.ms, 0);
    if (current.status === "done" && (!sum || Date.parse(current.entered_at) < from)) continue;
    rows.push({
      id: t.id, title: t.title, code: project?.key && t.number ? `${project.key}-${t.number}` : null,
      brand: project ? { name: project.name, color: project.color } : null,
      people: who.map((u) => people.get(u)?.full_name).filter((n): n is string => !!n),
      stage: current.status, since: current.entered_at, since_partial: current.partial, times, total: sum,
    });
  }

  const report: TimeReport = {
    now: new Date(now).toISOString(),
    stages: TIMED_STAGES.map((stage) => {
      const l = total.get(stage) ?? [];
      return { stage, avg: mean(l), longest: l.length ? l.reduce((a, b) => Math.max(a, b)) : null, tasks: l.length, open: open.get(stage) ?? 0 };
    }),
    complete: { avg: mean(finished), tasks: finished.length },
    people: averages(byPerson), brands: averages(byBrand), types: averages(byType), rows,
  };
  return NextResponse.json(report);
}
