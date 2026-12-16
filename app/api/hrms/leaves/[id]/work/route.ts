import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, istToday } from "../../../attendance/_lib/helpers";
import { dayRange, employeeName, notifyHR, notifyUsers } from "../../../attendance/_lib/notifications";

type Params = { params: Promise<{ id: string }> };
const err = (error: string, status = 400) => NextResponse.json({ error }, { status });

const STATUS_LABEL: Record<string, string> = { todo: "To do", in_progress: "In progress", waiting: "In review", client_changes: "Client changes" };
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

export type LeaveTaskUrgency = "overdue" | "during" | "before" | "later";

/** Loads the request and checks the viewer is its applicant, HR, or the applicant's reporting manager. */
async function load(id: string) {
  const ctx = await getAuthContext();
  if (!ctx) return { error: err("Unauthorized", 401) };
  const admin = adminClient();
  const { data: leave } = await admin.from("hr_leave_applications")
    .select("id, from_date, to_date, status, employee:hr_employees!employee_id(id, user_id, reporting_manager_id)")
    .eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!leave) return { error: err("Leave request not found", 404) };
  const emp = leave.employee as unknown as { id: string; user_id: string | null; reporting_manager_id: string | null };
  const isOwn = !!ctx.employeeId && emp.id === ctx.employeeId;
  const isManager = !!ctx.employeeId && emp.reporting_manager_id === ctx.employeeId;
  if (!isOwn && !isManager && !isHR(ctx.role)) return { error: err("You can't see this request", 403) };
  return { ctx, admin, leave, emp, isOwn };
}

/** True when the replies table (RUN-ME-67) exists. */
async function repliesReady(admin: ReturnType<typeof adminClient>) {
  const { error } = await admin.from("hr_leave_replies").select("id").limit(1);
  return !error;
}

/**
 * GET → the applicant's unfinished tasks (with how urgent each is for these leave dates)
 * and the replies on this request.
 */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await load(id);
  if ("error" in r) return r.error;
  const { admin, leave, emp, ctx } = r;

  type Row = { id: string; title: string; status: string; priority: string | null; due_date: string | null; hold_at: string | null; number: number | null; project: { key: string | null; name: string } | { key: string | null; name: string }[] | null };
  let tasks: Row[] = [];
  if (emp.user_id) {
    const { data: links } = await admin.from("task_assignees").select("task_id").eq("user_id", emp.user_id);
    const ids = (links ?? []).map((l) => l.task_id as string);
    const select = "id, title, status, priority, due_date, hold_at, number, project:task_projects!project_id(key, name)";
    const [byLink, byOwner] = await Promise.all([
      ids.length ? admin.from("tasks").select(select).in("id", ids).eq("workspace_id", ctx.workspaceId).neq("status", "done").is("deleted_at", null) : Promise.resolve({ data: [] }),
      admin.from("tasks").select(select).eq("assignee_id", emp.user_id).eq("workspace_id", ctx.workspaceId).neq("status", "done").is("deleted_at", null),
    ]);
    const seen = new Map<string, Row>();
    for (const t of [...((byLink.data ?? []) as Row[]), ...((byOwner.data ?? []) as Row[])]) seen.set(t.id, t);
    tasks = [...seen.values()];
  }

  const today = istToday();
  const urgency = (due: string | null): LeaveTaskUrgency =>
    !due ? "later" : due < today ? "overdue" : due >= leave.from_date && due <= leave.to_date ? "during" : due < leave.from_date ? "before" : "later";
  const order: Record<LeaveTaskUrgency, number> = { overdue: 0, during: 1, before: 2, later: 3 };
  const list = tasks.map((t) => {
    const p = Array.isArray(t.project) ? t.project[0] ?? null : t.project;
    return {
      id: t.id, title: t.title, status: t.status, status_label: STATUS_LABEL[t.status] ?? t.status,
      priority: t.priority ?? "none", due_date: t.due_date, on_hold: !!t.hold_at,
      key: t.number ? `${p?.key ?? "TASK"}-${t.number}` : null, brand: p?.name ?? null,
      urgency: t.hold_at ? ("later" as LeaveTaskUrgency) : urgency(t.due_date),
    };
  }).sort((a, b) => order[a.urgency] - order[b.urgency] || (PRIORITY_RANK[a.priority] ?? 4) - (PRIORITY_RANK[b.priority] ?? 4) || String(a.due_date ?? "9").localeCompare(String(b.due_date ?? "9")));

  const summary = {
    total: list.length,
    overdue: list.filter((t) => t.urgency === "overdue").length,
    during: list.filter((t) => t.urgency === "during").length,
    before: list.filter((t) => t.urgency === "before").length,
    urgent: list.filter((t) => t.priority === "urgent" || t.priority === "high").length,
    in_review: list.filter((t) => t.status === "waiting").length,
  };

  let replies: { id: string; body: string; created_at: string; author_id: string | null; author_name: string; mine: boolean }[] = [];
  const ready = await repliesReady(admin);
  if (ready) {
    const { data } = await admin.from("hr_leave_replies").select("id, body, created_at, author_id").eq("leave_id", id).order("created_at");
    const authorIds = [...new Set((data ?? []).map((x) => x.author_id).filter(Boolean))] as string[];
    const { data: people } = authorIds.length ? await admin.from("profiles").select("user_id, full_name").in("user_id", authorIds) : { data: [] };
    const names = new Map((people ?? []).map((p) => [p.user_id as string, p.full_name as string]));
    replies = (data ?? []).map((x) => ({ ...x, author_name: names.get(x.author_id ?? "") ?? "Someone", mine: x.author_id === ctx.userId }));
  }

  return NextResponse.json({ tasks: list, summary, replies, replies_ready: ready, can_reply: ready });
}

/** POST { body } → adds a reply. The applicant is told about the reply; when the applicant replies, the approvers are told. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await load(id);
  if ("error" in r) return r.error;
  const { admin, leave, emp, ctx, isOwn } = r;
  if (!(await repliesReady(admin))) return err("Replies are not switched on yet");
  const body = String((await request.json().catch(() => ({}))).body ?? "").trim().slice(0, 2000);
  if (!body) return err("Write a reply first");

  const { data, error } = await admin.from("hr_leave_replies")
    .insert({ workspace_id: ctx.workspaceId, leave_id: id, author_id: ctx.userId, body }).select("id, body, created_at, author_id").single();
  if (error) return err(error.message);

  const { data: me } = await admin.from("profiles").select("full_name").eq("user_id", ctx.userId).maybeSingle();
  const myName = (me?.full_name as string | undefined) ?? "Someone";
  const short = body.length > 140 ? `${body.slice(0, 140)}…` : body;
  const link = { entity_type: "leave_application", entity_id: id };
  if (isOwn) {
    const who = await employeeName(admin, emp.id);
    const notice = { type: "leave_request" as const, title: `${who} replied about their leave`, body: `${dayRange(leave.from_date, leave.to_date)}: ${short}`, ...link };
    await notifyHR(admin, ctx.workspaceId, notice, [ctx.userId]).catch(() => {});
    if (emp.reporting_manager_id) {
      const { data: mgr } = await admin.from("hr_employees").select("user_id").eq("id", emp.reporting_manager_id).maybeSingle();
      await notifyUsers(admin, ctx.workspaceId, [mgr?.user_id as string | null], notice, [ctx.userId]).catch(() => {});
    }
  } else {
    await notifyUsers(admin, ctx.workspaceId, [emp.user_id], {
      type: "leave_decision", title: `${myName} replied to your leave request`, body: short, ...link,
    }, [ctx.userId]).catch(() => {});
  }
  return NextResponse.json({ reply: { ...data, author_name: myName, mine: true } });
}
