import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isLead, readOnlyResponse, syncWorkspace } from "../_lib/helpers";
import { trashReady } from "../_lib/trash";
import { ensureProjectBoard } from "../_lib/board";

const PROJECT_SELECT = "id, name, description, status, color, icon, team_id, archived_at, owner_id, created_at, key";

/** "Design Tasks" → "DES" */
const deriveKey = (name: string) => (name.replace(/[^A-Za-z]/g, "").slice(0, 3) || "PRJ").toUpperCase();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const withoutTrash = <Q extends { is: any }>(q: Q, ready: boolean): Q => (ready ? q.is("total.deleted_at", null).is("open.deleted_at", null) : q);
const countOf = (v: unknown) => (v as { count: number }[] | null)?.[0]?.count ?? 0;

/** People on each brand's open or recently finished tasks (the last 60 days), whatever team they are in. */
async function peoplePerBrand(admin: ReturnType<typeof adminClient>, workspaceId: string, trash: boolean): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  for (let from = 0; ; from += 1000) {
    let q = admin.from("task_assignees").select("task_id, user_id, tasks!inner(project_id)").eq("tasks.workspace_id", workspaceId)
      .not("tasks.project_id", "is", null).or(`status.neq.done,completed_at.gte.${since}`, { referencedTable: "tasks" });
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

/** Brands with their full task counts (the same for everyone). ?people=1 adds how many people work on each. */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = adminClient();
  // Open/total task counts come with the brands, counted by the database.
  const trash = await trashReady(admin);
  const withPeople = request.nextUrl.searchParams.get("people") === "1";
  let q = withoutTrash(admin.from("task_projects").select(`${PROJECT_SELECT}, total:tasks!tasks_project_id_fkey(count), open:tasks!tasks_project_id_fkey(count)`), trash)
    .neq("open.status", "done").eq("workspace_id", ctx.workspaceId);
  if (request.nextUrl.searchParams.get("archived") !== "1") q = q.is("archived_at", null);
  const [{ data, error }, people] = await Promise.all([
    q.order("position").order("created_at"),
    withPeople ? peoplePerBrand(admin, ctx.workspaceId, trash) : null,
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({
    projects: (data ?? []).map(({ total, open, ...p }) => ({ ...p, task_count: countOf(total), open_count: countOf(open), ...(people ? { people_count: people.get(p.id)?.size ?? 0 } : {}) })),
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.readOnly) return readOnlyResponse();
  syncWorkspace(ctx.workspaceId);

  if (!isLead(ctx.role)) return NextResponse.json({ error: "Only the CEO and team leads can create brands" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const name = (body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "Brand name is required" }, { status: 400 });

  const admin = adminClient();
  const { data, error } = await admin
    .from("task_projects")
    .insert({
      workspace_id: ctx.workspaceId,
      name,
      description: body.description ?? null,
      team_id: body.team_id || null,
      color: body.color ?? "#6366f1",
      icon: body.icon ?? null,
      owner_id: ctx.userId,
      created_by: ctx.userId,
      position: Date.now() % 2147483647,
      key: (typeof body.key === "string" && /^[A-Za-z]{2,6}$/.test(body.key) ? body.key : deriveKey(name)).toUpperCase(),
    })
    .select(PROJECT_SELECT)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Default board + status columns, and the creator (plus chosen members / team) as project members.
  await ensureProjectBoard(admin, ctx.workspaceId, data.id, ctx.userId);
  const memberIds = new Set<string>([ctx.userId, ...(Array.isArray(body.member_ids) ? body.member_ids : [])]);
  if (body.team_id) {
    const { data: tm } = await admin.from("team_members").select("user_id").eq("team_id", body.team_id);
    for (const m of tm ?? []) memberIds.add(m.user_id);
  }
  const { data: valid } = await admin.from("profiles").select("user_id")
    .eq("workspace_id", ctx.workspaceId).in("user_id", Array.from(memberIds));
  if (valid?.length) {
    await admin.from("task_project_members").upsert(valid.map((v) => ({
      project_id: data.id, user_id: v.user_id, workspace_id: ctx.workspaceId, role: v.user_id === ctx.userId ? "owner" : "member",
    })));
  }

  return NextResponse.json({ project: { ...data, task_count: 0, open_count: 0 } });
}
