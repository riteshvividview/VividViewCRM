import { NextResponse, type NextRequest } from "next/server";
import { adminClient, getAuthContext } from "../../_lib/helpers";
import { canReadTask } from "../../_lib/teams";

/** When this task entered and left each status. Everyone who can open the task sees it. The database records it by itself (RUN-ME-61). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const admin = adminClient();
  // All at once; the answer is only sent if this person may open the task.
  const [allowed, { data, error }, { data: task }, { data: done }] = await Promise.all([
    canReadTask(admin, ctx, id),
    admin.from("task_status_history").select("status, entered_at, left_at, partial").eq("task_id", id).eq("workspace_id", ctx.workspaceId).order("entered_at").order("id"),
    admin.from("tasks").select("created_at, created_by, completed_at").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle(),
    // Who completed it: the last time it was marked done.
    admin.from("task_activity_log").select("actor_id").eq("task_id", id).contains("metadata", { completed: true }).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!allowed) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  const ids = [task?.created_by, done?.actor_id].filter((x): x is string => !!x);
  const { data: people } = ids.length ? await admin.from("profiles").select("user_id, full_name").in("user_id", ids) : { data: [] as { user_id: string; full_name: string }[] };
  const nameOf = (u?: string | null) => (u && people?.find((p) => p.user_id === u)?.full_name) || null;
  const made = task ? { created_at: task.created_at, created_by: nameOf(task.created_by), completed_at: task.completed_at, completed_by: task.completed_at ? nameOf(done?.actor_id) : null } : null;
  if (error) return NextResponse.json({ error: "Run RUN-ME-61-status-time.sql in Supabase first." }, { status: 503 });
  return NextResponse.json({ now: new Date().toISOString(), stays: data ?? [], ...made });
}
