import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, writeAuditLog } from "../../attendance/_lib/helpers";
import { ALL, readApprovers, type ApproverMap } from "@/lib/hrms/approvers";

const forbidden = () => NextResponse.json({ error: "Only a super admin can choose leave approvers" }, { status: 403 });
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** Departments, the people who can be chosen, and the current choice. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return forbidden();
  const admin = adminClient();
  const [deps, people, map] = await Promise.all([
    admin.from("hr_departments").select("id, name").eq("workspace_id", ctx.workspaceId).order("name"),
    admin.from("hr_employees").select("id, employee_code, full_name, department_id, time_type, profiles(full_name, role)")
      .eq("workspace_id", ctx.workspaceId).in("status", ["active", "on_notice"]).not("user_id", "is", null),
    readApprovers(admin, ctx.workspaceId),
  ]);
  const { error: columnMissing } = await admin.from("hr_settings").select("leave_approvers").limit(1);
  return NextResponse.json({
    ready: !columnMissing,
    departments: deps.data ?? [],
    people: (people.data ?? [])
      .filter((e) => one(e.profiles as { role?: string } | null)?.role !== "super_admin" && e.time_type !== "no_timings")
      .map((e) => ({ id: e.id, code: e.employee_code, department_id: e.department_id, name: one(e.profiles as { full_name?: string } | null)?.full_name ?? e.full_name ?? e.employee_code }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    approvers: map,
  });
}

/** PUT { approvers: { "<department id>" | "all": [employee ids] } } */
export async function PUT(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return forbidden();
  const body = await request.json().catch(() => ({}));
  const raw = body.approvers;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  const admin = adminClient();
  const [{ data: deps }, { data: people }] = await Promise.all([
    admin.from("hr_departments").select("id").eq("workspace_id", ctx.workspaceId),
    admin.from("hr_employees").select("id").eq("workspace_id", ctx.workspaceId).in("status", ["active", "on_notice"]),
  ]);
  const depIds = new Set((deps ?? []).map((d) => d.id as string));
  const empIds = new Set((people ?? []).map((e) => e.id as string));
  const approvers: ApproverMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k !== ALL && !depIds.has(k)) return NextResponse.json({ error: "Unknown department" }, { status: 400 });
    if (!Array.isArray(v) || v.length > 10) return NextResponse.json({ error: "Choose up to 10 people per department" }, { status: 400 });
    const ids = [...new Set(v.map(String))];
    if (ids.some((id) => !empIds.has(id))) return NextResponse.json({ error: "Someone chosen is not an active employee" }, { status: 400 });
    if (ids.length) approvers[k] = ids;
  }
  const { error } = await admin.from("hr_settings").upsert(
    { workspace_id: ctx.workspaceId, leave_approvers: approvers, updated_by: ctx.userId, updated_at: new Date().toISOString() },
    { onConflict: "workspace_id" },
  );
  if (error) {
    const missing = /leave_approvers/.test(error.message);
    return NextResponse.json({ error: missing ? "Run RUN-ME-80-leave-approvers.sql in Supabase first." : error.message }, { status: 400 });
  }
  await writeAuditLog(admin, ctx.workspaceId, { entity_type: "hrms_settings", action: "updated", description: "Leave approvers", performed_by: ctx.userId });
  return NextResponse.json({ approvers });
}
