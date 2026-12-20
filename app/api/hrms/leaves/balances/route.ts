import { NOT_FREELANCER } from "@/lib/hrms/people";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, isValidDateString, istToday } from "../../attendance/_lib/helpers";
import { ensureYearBalances, readBalances } from "../_lib";

/**
 * GET ?employee_id= &date=  one person's leave balance (your own by default)
 * GET ?all=1                HR: everyone's, for the Balances page
 * Anyone without leave for the year gets it here, so nobody has to be set up by hand.
 */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  const sp = request.nextUrl.searchParams;
  const asked = sp.get("date") ?? "";
  const thisYear = Number(istToday().slice(0, 4));
  // Next year can be looked at (and booked) ahead; nothing further.
  const date = isValidDateString(asked) && Math.abs(Number(asked.slice(0, 4)) - thisYear) <= 1 ? asked : istToday();
  const year = Number(date.slice(0, 4));

  if (sp.get("all") === "1") {
    if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    await ensureYearBalances(admin, ctx.workspaceId, date);
    const [balances, { data: emps }] = await Promise.all([
      readBalances(admin, ctx.workspaceId, date),
      admin.from("hr_employees").select("id, employee_code, hr_departments!department_id(name), full_name, profiles(full_name, avatar_url)")
        .eq("workspace_id", ctx.workspaceId).or(NOT_FREELANCER).in("status", ["active", "on_notice"]).order("employee_code"),
    ]);
    return NextResponse.json({ year, balances, employees: emps ?? [] });
  }

  const id = sp.get("employee_id") || ctx.employeeId;
  if (!id) return NextResponse.json({ year, balances: [] });
  const { data: emp } = await admin.from("hr_employees").select("id, reporting_manager_id").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!emp) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  if (!isHR(ctx.role) && id !== ctx.employeeId && emp.reporting_manager_id !== ctx.employeeId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (year >= thisYear) await ensureYearBalances(admin, ctx.workspaceId, date, [id]);
  return NextResponse.json({ year, balances: await readBalances(admin, ctx.workspaceId, date, [id]) });
}

/**
 * POST { leave_type_id, old_days }: after a leave type was saved. Gives it to everyone who
 * doesn't have it yet and moves untouched quotas (still the old number, no policy) to the new one.
 */
export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const admin = adminClient();
  const body = await request.json().catch(() => ({}));
  const year = Number(istToday().slice(0, 4));
  const { data: type } = await admin.from("hr_leave_types").select("id, days_per_year").eq("id", body.leave_type_id ?? "").eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!type) return NextResponse.json({ error: "Leave type not found" }, { status: 404 });

  const old = Number(body.old_days);
  if (body.old_days != null && Number.isFinite(old) && old !== Number(type.days_per_year)) {
    const { data: withPolicy } = await admin.from("hr_employee_leave_policy").select("employee_id").eq("workspace_id", ctx.workspaceId).eq("is_active", true);
    const skip = new Set((withPolicy ?? []).map((p) => p.employee_id as string));
    const { data: rows } = await admin.from("hr_leave_balances").select("id, employee_id").eq("workspace_id", ctx.workspaceId).eq("leave_type_id", type.id).gte("year", year).eq("total_days", old);
    const ids = (rows ?? []).filter((r) => !skip.has(r.employee_id)).map((r) => r.id);
    if (ids.length) await admin.from("hr_leave_balances").update({ total_days: Number(type.days_per_year), updated_at: new Date().toISOString() }).in("id", ids);
  }
  await ensureYearBalances(admin, ctx.workspaceId, istToday());
  return NextResponse.json({ ok: true });
}
