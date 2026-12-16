import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isValidDateString, writeAuditLog } from "../attendance/_lib/helpers";
import { kekaConfigured, kekaGet, PARTS, runImport, type Part } from "./_lib";

export const maxDuration = 300;

const onlyAdmin = () => NextResponse.json({ error: "Only a super admin can use the Keka import" }, { status: 403 });

/** GET: is Keka connected, and the last few imports. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return onlyAdmin();
  let connected = false, people = 0, error: string | null = null;
  if (kekaConfigured()) {
    try {
      const j = await kekaGet<{ totalRecords?: number }>("hris/employees?pageSize=1&pageNumber=1");
      connected = true; people = j.totalRecords ?? 0;
    } catch (e) { error = (e as Error).message; }
  } else error = "Keka keys are not set on the server.";
  const { data: runs } = await adminClient().from("hr_import_runs").select("id, started_at, finished_at, status, counts, problems")
    .eq("workspace_id", ctx.workspaceId).order("started_at", { ascending: false }).limit(12);
  return NextResponse.json({ connected, people, error, runs: runs ?? [] });
}

/** POST { parts, include_former, from, to }: copies data from Keka. Reads Keka only. */
export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return onlyAdmin();
  if (!kekaConfigured()) return NextResponse.json({ error: "Keka keys are not set on the server." }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const parts = (Array.isArray(body.parts) ? body.parts : []).filter((p: string): p is Part => (PARTS as readonly string[]).includes(p));
  if (!parts.length) return NextResponse.json({ error: "Pick at least one thing to import" }, { status: 400 });
  const year = new Date().getFullYear();
  const from = isValidDateString(body.from) ? body.from : `${year}-01-01`;
  const to = isValidDateString(body.to) ? body.to : new Date().toISOString().slice(0, 10);
  if (from > to) return NextResponse.json({ error: "The start date is after the end date" }, { status: 400 });

  const admin = adminClient();
  const { data: running } = await admin.from("hr_import_runs").select("id").eq("workspace_id", ctx.workspaceId).eq("status", "running")
    .gt("started_at", new Date(Date.now() - 10 * 60000).toISOString()).limit(1);
  if (running?.length) return NextResponse.json({ error: "An import is already running. Try again in a few minutes." }, { status: 409 });

  const { data: run } = await admin.from("hr_import_runs").insert({ workspace_id: ctx.workspaceId, started_by: ctx.userId, counts: { parts, from, to } }).select("id").single();
  try {
    const result = await runImport(admin, ctx.workspaceId, { parts, includeFormer: body.include_former === true, from, to });
    const status = result.problems.length ? "finished_with_problems" : "finished";
    await admin.from("hr_import_runs").update({ finished_at: new Date().toISOString(), status, counts: result.counts, problems: result.problems }).eq("id", run?.id);
    await writeAuditLog(admin, ctx.workspaceId, { entity_type: "keka_import", entity_id: run?.id, action: "imported", description: `Keka import: ${parts.join(", ")}`, performed_by: ctx.userId });
    return NextResponse.json({ status, ...result });
  } catch (e) {
    const msg = (e as Error).message;
    await admin.from("hr_import_runs").update({ finished_at: new Date().toISOString(), status: "failed", problems: [msg] }).eq("id", run?.id);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
