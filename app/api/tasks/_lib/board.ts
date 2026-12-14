import type { SupabaseClient } from "@supabase/supabase-js";
import { STANDARD_COLUMNS, brokenMessage, columnOfStatus, isBroken, standardStatus } from "@/modules/tasks/lib/columns";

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
  return { boardId: board!.id, columns: (columns ?? []) as BoardColumn[] };
}

/** A move that can't be saved because the brand's column for that status is set up wrong. */
export class BrokenColumnError extends Error {}

/** Refuses a column whose name says one status while it counts as another. */
export function assertColumnWorks(col: BoardColumn) {
  if (isBroken(col)) throw new BrokenColumnError(brokenMessage(col.name));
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
  const broken = columns.find((c) => standardStatus(c.name) === status);
  if (broken) throw new BrokenColumnError(brokenMessage(broken.name));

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
