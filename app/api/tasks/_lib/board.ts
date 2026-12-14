import type { SupabaseClient } from "@supabase/supabase-js";
import { STATUS_CONFIG } from "@/modules/tasks/types";
import { STANDARD_COLUMNS, columnOfStatus, isBroken, standardStatus } from "@/modules/tasks/lib/columns";

export type StatusKey = "todo" | "in_progress" | "waiting" | "client_changes" | "done";

export interface BoardColumn {
  id: string;
  board_id: string;
  name: string;
  color: string | null;
  position: number;
  status_key: StatusKey;
  is_done_column: boolean;
}

/** Who changed a brand's columns, when and how (kept in the shared audit table). */
export const COLUMN_HISTORY = "task_brand_column";

export const COLUMN_SELECT = "id, board_id, name, color, position, status_key, is_done_column";

/**
 * Every project owns one kanban board with custom status columns (Bordio "statuses").
 * Creates the board and the default columns the first time a project is used.
 */
export async function ensureProjectBoard(
  admin: SupabaseClient,
  workspaceId: string,
  projectId: string,
  userId: string,
): Promise<{ boardId: string; columns: BoardColumn[] }> {
  let { data: board } = await admin.from("task_boards").select("id")
    .eq("project_id", projectId).is("archived_at", null).order("position").limit(1).maybeSingle();

  if (!board) {
    const created = await admin.from("task_boards").insert({
      project_id: projectId, workspace_id: workspaceId, name: "Board", type: "kanban",
      owner_id: userId, created_by: userId,
    }).select("id").single();
    if (created.error) throw new Error(created.error.message);
    board = created.data;
  }

  let { data: columns } = await admin.from("task_board_columns").select(COLUMN_SELECT)
    .eq("board_id", board!.id).order("position");
  if (!columns || columns.length === 0) {
    const inserted = await admin.from("task_board_columns").insert(
      STANDARD_COLUMNS.map((c, i) => ({
        board_id: board!.id, workspace_id: workspaceId, name: c.name, color: c.color,
        position: i, status_key: c.status_key, is_done_column: c.status_key === "done",
      })),
    ).select(COLUMN_SELECT);
    if (inserted.error) throw new Error(inserted.error.message);
    columns = inserted.data;
  }
  let list = (columns ?? []) as BoardColumn[];
  if (list.some(isBroken)) list = await repairColumns(admin, workspaceId, projectId, board!.id, list);
  return { boardId: board!.id, columns: list };
}

/**
 * A standard column ("In review") that was set to count as another status gets its meaning back by
 * itself, so tasks can always be moved there. No task changes status: the ones in it that have the
 * other status move to that status's own column.
 */
async function repairColumns(
  admin: SupabaseClient, workspaceId: string, projectId: string, boardId: string, columns: BoardColumn[],
): Promise<BoardColumn[]> {
  for (const c of columns.filter(isBroken)) {
    const means = standardStatus(c.name)!;
    const home = await ensureStatusColumn(admin, workspaceId, boardId, columns, c.status_key);
    const moved = await admin.from("tasks").update({ board_column_id: home.id }).eq("board_column_id", c.id).eq("status", c.status_key);
    if (moved.error) throw new Error(moved.error.message);
    const fixed = await admin.from("task_board_columns")
      .update({ status_key: means, is_done_column: means === "done", updated_at: new Date().toISOString() })
      .eq("id", c.id).eq("status_key", c.status_key).select("id");
    if (fixed.error) throw new Error(fixed.error.message);
    // Two people at once: only the first one writes the history line.
    if (fixed.data.length) await admin.from("hr_audit_logs").insert({
      workspace_id: workspaceId, entity_type: COLUMN_HISTORY, entity_id: projectId, action: "repaired", performed_by: null,
      description: `set "${c.name}" back to counting as ${STATUS_CONFIG[means].label} (it counted as ${STATUS_CONFIG[c.status_key].label})`,
      changes: { before: c },
    });
  }
  const { data, error } = await admin.from("task_board_columns").select(COLUMN_SELECT).eq("board_id", boardId).order("position");
  if (error) throw new Error(error.message);
  return data as BoardColumn[];
}

/**
 * The board's column for a status. A board that lost its column for a status gets it back when
 * a task is moved there; otherwise the task would silently land in the first column.
 */
export async function ensureStatusColumn(
  admin: SupabaseClient, workspaceId: string, boardId: string, columns: BoardColumn[], status: StatusKey,
): Promise<BoardColumn> {
  const found = columnOfStatus(columns, status);
  if (found) return found;

  const order = STANDARD_COLUMNS.map((c) => c.status_key);
  const std = STANDARD_COLUMNS[order.indexOf(status)];
  // Right before the first column of a later status.
  const at = columns.find((c) => order.indexOf(c.status_key) > order.indexOf(status))?.position ?? Math.max(-1, ...columns.map((c) => c.position)) + 1;
  // Positions are unique per board, so make room one column at a time, from the right.
  for (const c of columns.filter((c) => c.position >= at).sort((a, b) => b.position - a.position)) {
    const moved = await admin.from("task_board_columns").update({ position: c.position + 1 }).eq("id", c.id);
    if (moved.error) throw new Error(moved.error.message);
  }
  const { data, error } = await admin.from("task_board_columns").insert({
    board_id: boardId, workspace_id: workspaceId, name: std.name, color: std.color, position: at, status_key: status, is_done_column: status === "done",
  }).select(COLUMN_SELECT).single();
  if (error) throw new Error(error.message);
  return data as BoardColumn;
}

/** The project board's column for the given base status, or its first column. */
export function columnForStatus(columns: BoardColumn[], status: StatusKey): BoardColumn | undefined {
  return columnOfStatus(columns, status) ?? columns[0];
}
