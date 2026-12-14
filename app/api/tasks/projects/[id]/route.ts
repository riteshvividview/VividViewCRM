import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ensureProjectBoard } from "../../_lib/board";
import { loadProject, peoplePerBrand } from "../_lib";
import { trashReady } from "../../_lib/trash";
import { readOnlyResponse, syncWorkspace } from "../../_lib/helpers";
import { deleteR2, r2Enabled } from "../../_lib/files";

type Params = { params: Promise<{ id: string }> };

/**
 * Project with its board columns and members, plus everyone who has tasks in it (role "assigned").
 * ?columns=1: only the columns.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  const { ctx, admin, canManage } = r;

  if (request.nextUrl.searchParams.get("columns") === "1") {
    return NextResponse.json({ columns: (await ensureProjectBoard(admin, ctx.workspaceId, id, ctx.userId)).columns });
  }

  const [{ data: project }, board, { data: added }, { data: list }, people] = await Promise.all([
    admin.from("task_projects").select("id, name, description, status, color, icon, team_id, archived_at, owner_id, start_date, end_date, created_at, key").eq("id", id).single(),
    ensureProjectBoard(admin, ctx.workspaceId, id, ctx.userId),
    admin.from("task_project_members").select("user_id, role, added_at").eq("project_id", id),
    admin.auth.admin.listUsers({ perPage: 1000 }),
    trashReady(admin).then((trash) => peoplePerBrand(admin, ctx.workspaceId, trash, id)),
  ]);

  const members: { user_id: string; role: string; added_at: string | null }[] = [...(added ?? [])];
  for (const user_id of people.get(id) ?? []) if (!members.some((m) => m.user_id === user_id)) members.push({ user_id, role: "assigned", added_at: null });
  const userIds = members.map((m) => m.user_id);
  const { data: profiles } = userIds.length
    ? await admin.from("profiles").select("user_id, full_name, avatar_url, disabled").in("user_id", userIds)
    : { data: [] as { user_id: string; full_name: string; avatar_url: string | null; disabled: boolean }[] };
  const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  // Emails live in auth.users (service role only).
  const emails = new Map<string, string>();
  for (const u of list?.users ?? []) if (userIds.includes(u.id) && u.email) emails.set(u.id, u.email);

  return NextResponse.json({
    project,
    board_id: board.boardId,
    columns: board.columns,
    members: members.map((m) => ({
      id: m.user_id, role: m.role, email: emails.get(m.user_id) ?? null, added_at: m.added_at, full_name: byId.get(m.user_id)?.full_name ?? "Unknown", avatar_url: byId.get(m.user_id)?.avatar_url ?? null, disabled: !!byId.get(m.user_id)?.disabled,
    })),
    can_manage: canManage,
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  syncWorkspace(r.ctx.workspaceId);
  if (!r.canManage) return NextResponse.json({ error: "Only the project owner or HR can change project settings" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const update: Record<string, unknown> = {};
  if ("key" in body) {
    if (typeof body.key !== "string" || !/^[A-Za-z]{2,6}$/.test(body.key)) return NextResponse.json({ error: "Key must be 2–6 letters" }, { status: 400 });
    body.key = body.key.toUpperCase();
  }
  for (const k of ["name", "description", "color", "icon", "status", "start_date", "end_date", "team_id", "key"]) {
    if (k in body) update[k] = body[k] === "" ? null : body[k];
  }
  if ("archived" in body) update.archived_at = body.archived ? new Date().toISOString() : null;
  if (typeof update.name === "string" && !update.name.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  update.updated_at = new Date().toISOString();

  const { data, error } = await r.admin.from("task_projects").update(update).eq("id", id)
    .select("id, name, description, status, color, icon, team_id, archived_at, owner_id, start_date, end_date, created_at, key").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ project: data });
}

/** Permanently deletes the project and its Brand Assets. Its tasks are kept but unlinked from the project. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  syncWorkspace(r.ctx.workspaceId);
  if (!r.canManage) return NextResponse.json({ error: "Only the project owner or HR can delete a project" }, { status: 403 });

  const { data: assets } = await r.admin.from("brand_assets").select("file_path").eq("project_id", id);
  await r.admin.from("tasks").update({ project_id: null, board_id: null, board_column_id: null }).eq("project_id", id);
  const { error } = await r.admin.from("task_projects").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (assets?.length && r2Enabled()) await deleteR2(assets.map((a) => a.file_path as string)).catch(() => {});
  return NextResponse.json({ ok: true });
}
