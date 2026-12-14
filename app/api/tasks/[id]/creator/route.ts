import { NextResponse, type NextRequest } from "next/server";
import { adminClient, getAuthContext, isLead, readOnlyResponse, syncWorkspace } from "../../_lib/helpers";
import { tableMissing } from "../../_lib/brand-assets";
import { canAccessTask } from "../../_lib/teams";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * PUT { user_id }: the CEO and team leads change who created a task, also on completed and held ones.
 * Nothing shows in the task and nobody is notified; only the developer console lists it.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return bad("Unauthorized", 401);
  if (ctx.readOnly) return readOnlyResponse();
  if (!isLead(ctx.role)) return bad("Only team leads and the CEO can change who created a task", 403);

  const { id } = await params;
  const { user_id } = await request.json().catch(() => ({}));
  if (typeof user_id !== "string" || !/^[0-9a-f-]{36}$/i.test(user_id)) return bad("Choose a person");
  const admin = adminClient();
  if (!(await canAccessTask(admin, ctx, id))) return bad("Task not found", 404);
  const { data: task } = await admin.from("tasks").select("id, title, created_by").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!task) return bad("Task not found", 404);
  if (task.created_by === user_id) return NextResponse.json({ ok: true });

  const { data: people } = await admin.from("profiles").select("user_id, full_name, disabled").eq("workspace_id", ctx.workspaceId)
    .in("user_id", [user_id, ctx.userId, ...(task.created_by ? [task.created_by] : [])]);
  const person = (u: string | null) => people?.find((p) => p.user_id === u);
  const to = person(user_id);
  if (!to || to.disabled) return bad("This person is not in the workspace");

  // Recorded first: without the record the creator is not changed.
  const { data: record, error } = await admin.from("task_creator_changes").insert({
    workspace_id: ctx.workspaceId, task_id: id, task_title: task.title,
    from_user: task.created_by, from_name: person(task.created_by)?.full_name ?? null,
    to_user: user_id, to_name: to.full_name,
    changed_by: ctx.userId, changed_by_name: person(ctx.userId)?.full_name ?? "Someone",
  }).select("id").single();
  if (error) return tableMissing(error) ? bad("This is not switched on yet.", 503) : bad(error.message);

  // Only if nobody else changed it in the meantime.
  let q = admin.from("tasks").update({ created_by: user_id }).eq("id", id);
  q = task.created_by ? q.eq("created_by", task.created_by) : q.is("created_by", null);
  const { data: changed, error: failed } = await q.select("id");
  if (failed || !changed?.length) {
    await admin.from("task_creator_changes").delete().eq("id", record.id);
    return bad(failed?.message ?? "Someone else just changed it. Please try again.", failed ? 400 : 409);
  }
  syncWorkspace(ctx.workspaceId, { tasks: [id] });
  return NextResponse.json({ ok: true });
}
