import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { COLUMN_SELECT, ensureProjectBoard, type StatusKey } from "../../../_lib/board";
import { loadProject } from "../../_lib";
import { STATUS_CONFIG } from "@/modules/tasks/types";
import { lockedStatus, standardStatus } from "@/modules/tasks/lib/columns";
import { readOnlyResponse, syncWorkspace } from "../../../_lib/helpers";

type Params = { params: Promise<{ id: string }> };
const STATUS_KEYS: StatusKey[] = ["todo", "in_progress", "waiting", "client_changes", "done"];

const noManage = () => NextResponse.json({ error: "Only team leads and the CEO can change a brand's columns" }, { status: 403 });

/** Who changed a brand's columns, when and how (kept in the shared audit table). */
const HISTORY = "task_brand_column";
type Loaded = Exclude<Awaited<ReturnType<typeof loadProject>>, { error: NextResponse }>;
async function record({ admin, ctx, project }: Loaded, action: string, description: string, changes: Record<string, unknown> = {}) {
  const { error } = await admin.from("hr_audit_logs").insert({
    workspace_id: ctx.workspaceId, entity_type: HISTORY, entity_id: project.id, action, description, changes, performed_by: ctx.userId,
  });
  if (error) console.error("[columns] history not saved:", error.message);
}

/** The brand's last 100 column changes. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (!r.canManage) return noManage();
  const { data, error } = await r.admin.from("hr_audit_logs").select("id, description, performed_by, created_at")
    .eq("workspace_id", r.ctx.workspaceId).eq("entity_type", HISTORY).eq("entity_id", id).order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const ids = [...new Set((data ?? []).map((d) => d.performed_by).filter(Boolean))];
  const { data: people } = ids.length ? await r.admin.from("profiles").select("user_id, full_name").in("user_id", ids) : { data: [] };
  return NextResponse.json({ history: (data ?? []).map((d) => ({
    id: d.id, text: d.description, at: d.created_at, who: people?.find((p) => p.user_id === d.performed_by)?.full_name ?? "Someone",
  })) });
}

/** Add a custom status column. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  if (!r.canManage) return noManage();
  syncWorkspace(r.ctx.workspaceId);
  const { ctx, admin } = r;

  const body = await request.json().catch(() => ({}));
  const name = (body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const status_key: StatusKey = standardStatus(name) ?? (STATUS_KEYS.includes(body.status_key) ? body.status_key : "in_progress");

  const { boardId, columns } = await ensureProjectBoard(admin, ctx.workspaceId, id, ctx.userId);
  const { data, error } = await admin.from("task_board_columns").insert({
    board_id: boardId, workspace_id: ctx.workspaceId, name, color: body.color ?? "#94a3b8",
    position: columns.length ? Math.max(...columns.map((c) => c.position)) + 1 : 0,
    status_key, is_done_column: status_key === "done",
  }).select(COLUMN_SELECT).single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await record(r, "added", `added the column "${name}"`);
  return NextResponse.json({ column: data });
}

/**
 * PATCH { id, name?, color?, status_key? } updates one column;
 * PATCH { order: [columnId…] } reorders all columns.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  if (!r.canManage) return noManage();
  syncWorkspace(r.ctx.workspaceId);
  const { ctx, admin } = r;
  const { columns } = await ensureProjectBoard(admin, ctx.workspaceId, id, ctx.userId);
  const body = await request.json().catch(() => ({}));

  if (Array.isArray(body.order)) {
    const asked = [...new Set<string>(body.order)].filter((cid) => columns.some((c) => c.id === cid));
    const order = [...asked, ...columns.map((c) => c.id).filter((cid) => !asked.includes(cid))];
    // Positions are unique per board: park every column past the end first, then number them.
    const past = Math.max(order.length, ...columns.map((c) => c.position + 1));
    for (const from of [past, 0]) {
      const done = await Promise.all(order.map((cid, i) => admin.from("task_board_columns").update({ position: from + i }).eq("id", cid)));
      const failed = done.find((d) => d.error);
      if (failed?.error) return NextResponse.json({ error: failed.error.message }, { status: 500 });
    }
    const nameOf = (cid: string) => columns.find((c) => c.id === cid)!.name;
    if (order.some((cid, i) => cid !== columns[i].id)) await record(r, "reordered", `changed the column order to ${order.map(nameOf).join(", ")}`, { order });
    return NextResponse.json({ ok: true });
  }

  const col = columns.find((c) => c.id === body.id);
  if (!col) return NextResponse.json({ error: "Column not found" }, { status: 404 });
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.name === "string") {
    if (!body.name.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    update.name = body.name.trim();
    const means = standardStatus(body.name);
    if (means && means !== col.status_key && body.name.trim().toLowerCase() !== col.name.trim().toLowerCase()) {
      return NextResponse.json({ error: `"${body.name.trim()}" is the name of a standard column. Choose another name.` }, { status: 400 });
    }
  }
  if (typeof body.color === "string") update.color = body.color;
  if (STATUS_KEYS.includes(body.status_key)) {
    // A standard column always means the same; it can only be put back to its own status.
    const locked = lockedStatus(col, columns);
    if (locked && body.status_key !== locked) {
      return NextResponse.json({ error: `"${col.name}" always counts as ${STATUS_CONFIG[locked].label}. This can't be changed.` }, { status: 400 });
    }
    update.status_key = body.status_key;
    update.is_done_column = body.status_key === "done";
  }
  const { data, error } = await admin.from("task_board_columns").update(update).eq("id", col.id).select(COLUMN_SELECT).single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Base status of tasks in the column follows the column.
  if (update.status_key) {
    await admin.from("tasks").update({
      status: update.status_key,
      completed_at: update.status_key === "done" ? new Date().toISOString() : null,
    }).eq("board_column_id", col.id).neq("status", update.status_key as string);
  }
  const label = (k: StatusKey) => STATUS_CONFIG[k].label;
  const said = [
    update.name && update.name !== col.name ? `renamed the column "${col.name}" to "${update.name}"` : "",
    update.color && update.color !== col.color ? `changed the colour of "${col.name}"` : "",
    update.status_key && update.status_key !== col.status_key ? `changed "${col.name}" from counting as ${label(col.status_key)} to ${label(update.status_key as StatusKey)}` : "",
  ].filter(Boolean);
  if (said.length) await record(r, "updated", said.join(" and "), { before: col, after: data });
  return NextResponse.json({ column: data });
}

/** DELETE ?column_id=… — tasks in it move to the first remaining column. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  if (!r.canManage) return noManage();
  syncWorkspace(r.ctx.workspaceId);
  const { ctx, admin } = r;
  const columnId = request.nextUrl.searchParams.get("column_id");
  const { columns } = await ensureProjectBoard(admin, ctx.workspaceId, id, ctx.userId);
  const col = columns.find((c) => c.id === columnId);
  if (!col) return NextResponse.json({ error: "Column not found" }, { status: 404 });
  if (columns.length <= 1) return NextResponse.json({ error: "A project needs at least one status" }, { status: 400 });

  const fallback = columns.find((c) => c.id !== col.id)!;
  await admin.from("tasks").update({ board_column_id: fallback.id, status: fallback.status_key }).eq("board_column_id", col.id);
  const { error } = await admin.from("task_board_columns").delete().eq("id", col.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await record(r, "deleted", `deleted the column "${col.name}"; its tasks moved to "${fallback.name}"`, { before: col });
  return NextResponse.json({ ok: true, moved_to: fallback.id });
}
