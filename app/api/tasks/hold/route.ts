import { NextResponse, type NextRequest } from "next/server";
import { adminClient, getAuthContext, isLead } from "../_lib/helpers";
import { visibleTaskIds } from "../_lib/teams";
import { workspacePeople } from "../_lib/serialize";
import { maybeSendHoldDigest } from "../_lib/hold";

/**
 * GET: the tasks on hold the caller can see (all of them for the CEO and team leads), with who held it, when and why.
 * ?count=1 gives only how many, for the sidebar badge.
 */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  if (request.nextUrl.searchParams.get("count") === "1") {
    const { data, error } = await admin.from("tasks").select("id").eq("workspace_id", ctx.workspaceId).not("hold_at", "is", null).is("deleted_at", null);
    if (error) return NextResponse.json({ count: 0 });
    const ids = (data ?? []).map((t) => t.id as string);
    return NextResponse.json({ count: ids.length ? (await visibleTaskIds(admin, ctx, ids)).size : 0 });
  }
  const [{ data, error }, people] = await Promise.all([
    admin.from("tasks")
      .select("id, title, number, status, priority, due_date, hold_at, hold_by, hold_reason, team_id, created_by, assignee_id, project:task_projects!project_id(id, name, color, key), team:teams!team_id(id, name, color), assignee_rows:task_assignees(user_id), file_rows:task_attachments(kind)")
      .eq("workspace_id", ctx.workspaceId).not("hold_at", "is", null).is("deleted_at", null)
      .order("hold_at", { ascending: false }),
    workspacePeople(admin, ctx.workspaceId),
  ]);
  if (error) return NextResponse.json({ error: "Run RUN-ME-57-task-on-hold.sql in Supabase first." }, { status: 400 });
  if (ctx.role === "super_admin") await maybeSendHoldDigest(admin, ctx.workspaceId).catch(() => false);
  const visible = await visibleTaskIds(admin, ctx, (data ?? []).map((t) => t.id as string));
  const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
  const items = (data ?? []).filter((t) => visible.has(t.id)).map((t) => {
    const onIt = t.created_by === ctx.userId || t.assignee_id === ctx.userId || t.hold_by === ctx.userId
      || ((t.assignee_rows ?? []) as { user_id: string }[]).some((a) => a.user_id === ctx.userId);
    const p = one(t.project) as { name: string; color: string | null; key: string | null } | null;
    return {
      id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date,
      code: p?.key && t.number ? `${p.key}-${t.number}` : null,
      brand: p ? { name: p.name, color: p.color } : null,
      team: one(t.team) as { name: string; color: string | null } | null,
      hold_at: t.hold_at, hold_reason: t.hold_reason,
      held_by: t.hold_by ? people.get(t.hold_by) ?? null : null,
      assignees: ((t.assignee_rows ?? []) as { user_id: string }[]).map((a) => people.get(a.user_id)).filter(Boolean),
      files: ((t.file_rows ?? []) as unknown[]).length,
      // Same rule as resuming in the task itself (DELETE /api/tasks/[id]/hold).
      can_resume: !ctx.readOnly && (isLead(ctx.role) || !!t.team_id || onIt),
    };
  });
  return NextResponse.json({ items });
}
