import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../attendance/_lib/helpers";
import { DEFAULT_SETTINGS, loadSettings } from "../_lib/engine";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({ settings: await loadSettings(adminClient(), ctx.workspaceId) });
}

export async function PUT(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const row: Record<string, unknown> = { workspace_id: ctx.workspaceId, updated_at: new Date().toISOString() };
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in body)) continue;
    row[k] = typeof def === "boolean" ? !!body[k] : typeof def === "string" ? String(body[k] ?? "").trim() : Number(body[k]);
    if (typeof def === "number" && !Number.isFinite(row[k])) {
      return NextResponse.json({ error: `Invalid ${k}` }, { status: 400 });
    }
  }
  if ("cycle_start_day" in row && !(Number.isInteger(row.cycle_start_day) && Number(row.cycle_start_day) >= 1 && Number(row.cycle_start_day) <= 28)) {
    return NextResponse.json({ error: "The cycle has to start between the 1st and the 28th" }, { status: 400 });
  }
  if ("joiner_cutoff_days" in row && !(Number.isInteger(row.joiner_cutoff_days) && Number(row.joiner_cutoff_days) >= 1 && Number(row.joiner_cutoff_days) <= 31)) {
    return NextResponse.json({ error: "New joiner days must be between 1 and 31" }, { status: 400 });
  }
  if ("pay_days_basis" in row && !(Number.isInteger(row.pay_days_basis) && Number(row.pay_days_basis) >= 0 && Number(row.pay_days_basis) <= 31)) {
    return NextResponse.json({ error: "Days in a pay month must be 0 (calendar days) or between 1 and 31" }, { status: 400 });
  }
  if ("pt_from_month" in row && row.pt_from_month !== "" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(row.pt_from_month))) {
    return NextResponse.json({ error: "Professional tax start must be a month like 2027-01" }, { status: 400 });
  }
  if ("joiner_cutoff_day" in row && !(Number.isInteger(row.joiner_cutoff_day) && Number(row.joiner_cutoff_day) >= 0 && Number(row.joiner_cutoff_day) <= 28)) {
    return NextResponse.json({ error: "The joining cutoff must be a day between 1 and 28 (0 = off)" }, { status: 400 });
  }
  if ("pt_from_month" in row && row.pt_from_month !== "" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(row.pt_from_month))) {
    return NextResponse.json({ error: "Professional tax start must be a month like 2027-01" }, { status: 400 });
  }
  if ("joiner_cutoff_day" in row && !(Number.isInteger(row.joiner_cutoff_day) && Number(row.joiner_cutoff_day) >= 0 && Number(row.joiner_cutoff_day) <= 28)) {
    return NextResponse.json({ error: "The joining cutoff must be a day between 1 and 28 (0 = off)" }, { status: 400 });
  }
  if ("wfh_cut_percent" in row && !(Number(row.wfh_cut_percent) >= 0 && Number(row.wfh_cut_percent) <= 100)) {
    return NextResponse.json({ error: "The work from home pay cut must be between 0 and 100%" }, { status: 400 });
  }

  const { error } = await adminClient().from("hr_payroll_settings").upsert(row, { onConflict: "workspace_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ settings: await loadSettings(adminClient(), ctx.workspaceId) });
}
