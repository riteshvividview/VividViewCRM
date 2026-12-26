import { NextResponse } from "next/server";
import { adminClient, getAuthContext } from "../../attendance/_lib/helpers";

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** Colleagues someone can tell about their leave: names only. Who approves leave is not shown here. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data } = await adminClient().from("hr_employees")
    .select("id, full_name, employee_code, department_id, hr_departments!department_id(name), profiles(full_name)")
    .eq("workspace_id", ctx.workspaceId).in("status", ["active", "on_notice"]).not("user_id", "is", null);
  const people = (data ?? []).filter((e) => e.id !== ctx.employeeId).map((e) => ({
    id: e.id,
    name: one(e.profiles as { full_name?: string } | null)?.full_name ?? e.full_name ?? e.employee_code,
    department: one(e.hr_departments as { name?: string } | null)?.name ?? null,
    same_team: !!ctx.departmentId && e.department_id === ctx.departmentId,
  })).sort((a, b) => Number(b.same_team) - Number(a.same_team) || String(a.name).localeCompare(String(b.name)));
  return NextResponse.json({ people });
}
