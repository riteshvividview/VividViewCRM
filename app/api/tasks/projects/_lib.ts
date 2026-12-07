import { NextResponse } from "next/server";
import { adminClient, getAuthContext, isLead, type AuthContext } from "../_lib/helpers";

type Loaded = {
  ctx: AuthContext;
  admin: ReturnType<typeof adminClient>;
  project: { id: string; name: string; owner_id: string | null; workspace_id: string };
  /** The CEO and team leads manage brands. */
  canManage: boolean;
};

/** People on each brand's open or recently finished tasks (the last 60 days), whatever team they are in. */
export async function peoplePerBrand(admin: ReturnType<typeof adminClient>, workspaceId: string, trash: boolean, projectId?: string): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  for (let from = 0; ; from += 1000) {
    let q = admin.from("task_assignees").select("task_id, user_id, tasks!inner(project_id)").eq("tasks.workspace_id", workspaceId)
      .not("tasks.project_id", "is", null).or(`status.neq.done,completed_at.gte.${since}`, { referencedTable: "tasks" });
    if (projectId) q = q.eq("tasks.project_id", projectId);
    if (trash) q = q.is("tasks.deleted_at", null);
    const { data, error } = await q.order("task_id").order("user_id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as unknown as { user_id: string; tasks: { project_id: string } }[]) {
      const set = out.get(r.tasks.project_id) ?? new Set<string>();
      out.set(r.tasks.project_id, set.add(r.user_id));
    }
    if ((data ?? []).length < 1000) return out;
  }
}

/** Auth + workspace check for /api/tasks/projects/[id]/* routes. */
export async function loadProject(projectId: string): Promise<Loaded | { error: NextResponse }> {
  const ctx = await getAuthContext();
  if (!ctx) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const admin = adminClient();
  const { data: project } = await admin.from("task_projects").select("id, name, owner_id, workspace_id")
    .eq("id", projectId).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!project) return { error: NextResponse.json({ error: "Project not found" }, { status: 404 }) };

  return { ctx, admin, project, canManage: isLead(ctx.role) };
}
