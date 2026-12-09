import { NextResponse, type NextRequest } from "next/server";
import { adminClient, getAuthContext } from "../../_lib/helpers";

/** When this task entered and left each status. Only the CEO can see it. The database records it by itself (RUN-ME-61). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return NextResponse.json({ error: "Not found" }, { status: 403 });
  const { id } = await params;
  const admin = adminClient();
  const [{ data, error }, { data: task }, { data: done }] = await Promise.all([
    admin.from("task_status_history").select("status, entered_at, left_at, partial").eq("task_id", id).eq("workspace_id", ctx.workspaceId).order("entered_at").order("id"),
    admin.from("tasks").select("created_at, created_by, completed_at").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle(),
    // Who completed it: the last time it was marked done.
    admin.from("task_activity_log").select("actor_id").eq("task_id", id).contains("metadata", { completed: true }).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const ids = [task?.created_by, done?.actor_id].filter((x): x is string => !!x);
  const { data: people } = ids.length ? await admin.from("profiles").select("user_id, full_name").in("user_id", ids) : { data: [] };
  const nameOf = (u?: string | null) => (u && people?.find((p) => p.user_id === u)?.full_name) || null;
  const made = task ? { created_at: task.created_at, created_by: nameOf(task.created_by), completed_at: task.completed_at, completed_by: task.completed_at ? nameOf(done?.actor_id) : null } : null;
  if (error) return NextResponse.json({ error: "Run RUN-ME-61-status-time.sql in Supabase first." }, { status: 503 });
  return NextResponse.json({ now: new Date().toISOString(), stays: data ?? [], ...made });
}
