import { NextResponse } from "next/server";
import { adminClient, getAuthContext, istToday, writeAuditLog } from "../../attendance/_lib/helpers";
import { kekaConfigured, runImport, type Part } from "../_lib";

export const maxDuration = 300;

/** Temporary, while some people still clock in on Keka: what one "Sync from Keka" brings in. */
const SYNC_PARTS: Part[] = ["leaves", "balances", "attendance"];
/**
 * Leave balances follow Keka only until the app opens to staff (1 Jan 2027). After that leave is applied here,
 * and copying Keka's balances would undo the Paid Leave carried into 2027.
 */
const BALANCES_UNTIL = "2026-12-31";
const partsFor = (today: string): Part[] => SYNC_PARTS.filter((p) => p !== "balances" || today <= BALANCES_UNTIL);
const SYNC_DAYS = 14;

/** GET: when the last sync ran. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data } = await adminClient().from("hr_import_runs").select("finished_at, status, counts")
    .eq("workspace_id", ctx.workspaceId).contains("counts", { sync: true }).not("finished_at", "is", null)
    .order("started_at", { ascending: false }).limit(1).maybeSingle();
  return NextResponse.json({ last: data ?? null, connected: kekaConfigured() });
}

/** POST: copy the last two weeks of attendance (with places), leave requests and leave balances from Keka. Reads Keka only. */
export async function POST() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return NextResponse.json({ error: "Only a super admin can sync from Keka" }, { status: 403 });
  if (!kekaConfigured()) return NextResponse.json({ error: "Keka is not connected on the server." }, { status: 400 });
  const admin = adminClient();
  const { data: running } = await admin.from("hr_import_runs").select("id").eq("workspace_id", ctx.workspaceId).eq("status", "running")
    .gt("started_at", new Date(Date.now() - 10 * 60000).toISOString()).limit(1);
  if (running?.length) return NextResponse.json({ error: "A sync is already running. Try again in a few minutes." }, { status: 409 });

  const to = istToday();
  const parts = partsFor(to);
  const start = new Date(to + "T00:00:00Z"); start.setUTCDate(start.getUTCDate() - (SYNC_DAYS - 1));
  const from = start.toISOString().slice(0, 10);
  const { data: run } = await admin.from("hr_import_runs").insert({ workspace_id: ctx.workspaceId, started_by: ctx.userId, counts: { parts, from, to, sync: true } }).select("id").single();
  try {
    const result = await runImport(admin, ctx.workspaceId, { parts, includeFormer: false, from, to, refresh: true });
    const status = result.problems.length ? "finished_with_problems" : "finished";
    await admin.from("hr_import_runs").update({ finished_at: new Date().toISOString(), status, counts: { ...result.counts, sync: true, from, to }, problems: result.problems }).eq("id", run?.id);
    await writeAuditLog(admin, ctx.workspaceId, { entity_type: "keka_import", entity_id: run?.id, action: "synced", description: `Keka sync ${from} to ${to}`, performed_by: ctx.userId }).catch(() => {});
    return NextResponse.json({ status, from, to, ...result });
  } catch (e) {
    const msg = (e as Error).message;
    await admin.from("hr_import_runs").update({ finished_at: new Date().toISOString(), status: "failed", problems: [msg] }).eq("id", run?.id);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
