import { NextResponse, type NextRequest } from "next/server";
import { adminClient, getAuthContext } from "../../_lib/helpers";

/** When this task entered and left each status. Only the CEO can see it. The database records it by itself (RUN-ME-61). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return NextResponse.json({ error: "Not found" }, { status: 403 });
  const { id } = await params;
  const { data, error } = await adminClient().from("task_status_history").select("status, entered_at, left_at, partial")
    .eq("task_id", id).eq("workspace_id", ctx.workspaceId).order("entered_at").order("id");
  if (error) return NextResponse.json({ error: "Run RUN-ME-61-status-time.sql in Supabase first." }, { status: 503 });
  return NextResponse.json({ now: new Date().toISOString(), stays: data ?? [] });
}
