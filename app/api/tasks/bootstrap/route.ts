import { NextResponse } from "next/server";
import { standardStatus } from "@/modules/tasks/lib/columns";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext } from "../_lib/helpers";
import { getTaskSettings } from "../_lib/settings";
import { COLUMN_SELECT, type BoardColumn } from "../_lib/board";
import { GET as membersGET } from "../members/route";
import { GET as teamsGET } from "../teams/route";
import { GET as projectsGET } from "../projects/route";
import { GET as typesGET } from "../types/route";

/** Every brand's status columns, so opening a task or Add Task needs no request of its own. */
async function brandColumns(workspaceId: string): Promise<Record<string, BoardColumn[]>> {
  const { data } = await adminClient().from("task_boards").select(`id, project_id, task_board_columns(${COLUMN_SELECT})`)
    .eq("workspace_id", workspaceId).is("archived_at", null).not("project_id", "is", null).order("position");
  const out: Record<string, BoardColumn[]> = {};
  for (const b of (data ?? []) as unknown as { project_id: string; task_board_columns: BoardColumn[] }[]) {
    if (!out[b.project_id] && b.task_board_columns.length) out[b.project_id] = b.task_board_columns.sort((x, y) => x.position - y.position)
      .map((c) => ({ ...c, status_key: standardStatus(c.name) ?? c.status_key }));
  }
  return out;
}

/**
 * Everything the Tasks app needs besides the tasks, in one request:
 * members, teams, brands, task types and the two settings every screen uses.
 * (Each part runs the same code as its own endpoint, all at the same time.)
 */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const read = async (res: Response) => (res.ok ? res.json() : {});
  const [members, teams, projects, types, settings, columns] = await Promise.all([
    membersGET().then(read),
    teamsGET().then(read),
    projectsGET(request).then(read),
    typesGET().then(read),
    getTaskSettings(adminClient(), ctx.workspaceId),
    brandColumns(ctx.workspaceId),
  ]);
  return NextResponse.json({
    members: members.members ?? [],
    teams: teams.teams ?? [],
    task_teams: teams.task_teams ?? [],
    team_fields: teams.team_fields ?? {},
    can_manage_teams: !!teams.can_manage,
    projects: projects.projects ?? [],
    types: types.types ?? [],
    columns,
    settings: { read_only: ctx.readOnly, delete_rule: settings.delete_rule },
  });
}
