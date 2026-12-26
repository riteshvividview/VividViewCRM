import { NextResponse } from "next/server";
import { adminClient, getAuthContext } from "../../attendance/_lib/helpers";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { readApprovers, scopeOf } from "@/lib/hrms/approvers";
import { PENDING_STATUSES } from "../_lib";

/** Pending leave a backup approver may decide: their departments' staff, never their own or a super admin's. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  const scope = scopeOf(await readApprovers(admin, ctx.workspaceId), ctx.employeeId);
  if (!scope.all && !scope.departments.length) return NextResponse.json({ approver: false, leaves: [] });
  let q = admin.from("hr_leave_applications")
    .select("id, days_count, from_date, to_date, reason, status, is_half_day, unpaid_days, created_at, rejection_reason, hr_leave_types(name, code, is_paid), hr_employees!employee_id!inner(id, employee_code, full_name, department_id, profiles(full_name, avatar_url, role))")
    .eq("workspace_id", ctx.workspaceId).in("status", PENDING_STATUSES).or(REAL_LEAVE)
    .neq("employee_id", ctx.employeeId!).order("created_at", { ascending: false }).limit(200);
  if (!scope.all) q = q.in("hr_employees.department_id", scope.departments);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const leaves = (data ?? []).filter((l) => {
    const e = Array.isArray(l.hr_employees) ? l.hr_employees[0] : l.hr_employees;
    const p = e && (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles);
    return (p as { role?: string } | null)?.role !== "super_admin";
  });
  return NextResponse.json({ approver: true, leaves });
}
