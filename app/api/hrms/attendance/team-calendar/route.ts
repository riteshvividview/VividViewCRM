import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, istToday } from "../_lib/helpers";
import { buildDays, type DayKind } from "../_lib/days";
import { NO_TIMINGS, NOT_FREELANCER } from "@/lib/hrms/people";

/** GET ?month=YYYY-MM: every active person and what each day of the month was. HR/CEO: everyone; team lead: direct reports. */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const hr = isHR(ctx.role);
  if (!hr && ctx.role !== "team_lead") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const month = request.nextUrl.searchParams.get("month") ?? istToday().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Invalid month" }, { status: 400 });
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`, to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const db = adminClient();

  let q = db.from("hr_employees")
    .select("id, employee_code, full_name, designation, time_type, department_id, date_of_joining, date_of_exit, profiles(full_name, avatar_url), hr_departments!department_id(name)")
    .eq("workspace_id", ctx.workspaceId).in("status", ["active", "on_notice"]).or(NOT_FREELANCER);
  if (!hr) q = q.eq("reporting_manager_id", ctx.employeeId ?? "00000000-0000-0000-0000-000000000000");
  const { data: emps, error } = await q.order("full_name").limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const people = (emps ?? []).filter((e) => e.time_type !== NO_TIMINGS && (!e.date_of_joining || e.date_of_joining <= to) && (!e.date_of_exit || e.date_of_exit >= from));
  const days = await buildDays(db, ctx.workspaceId, people, from, to);

  const rows = people.map((e) => {
    const p = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles) as { full_name?: string; avatar_url?: string } | null;
    const d = (Array.isArray(e.hr_departments) ? e.hr_departments[0] : e.hr_departments) as { name?: string } | null;
    const lines = days.get(e.id) ?? [];
    const count = (k: DayKind[]) => lines.filter((l) => k.includes(l.kind)).length;
    const worked = lines.filter((l) => l.work_minutes);
    return {
      employee_id: e.id, name: p?.full_name || e.full_name || e.employee_code, code: e.employee_code, designation: e.designation,
      department: d?.name ?? null, avatar_url: p?.avatar_url ?? null,
      days: lines.map((l) => ({ date: l.date, kind: l.kind, late_by: l.late_by, leave: l.leave?.name ?? null, holiday: l.holiday, has_place: l.has_map,
        check_in: l.check_in, check_out: l.check_out, work_minutes: l.work_minutes, reason: !!l.staff_reason, excused: l.excused })),
      totals: {
        present: count(["present", "late", "wfh", "half_day", "half_leave"]), late: count(["late"]), wfh: count(["wfh"]),
        leave: count(["paid_leave", "unpaid_leave"]) + count(["half_leave"]) / 2, unpaid: count(["unpaid_leave"]),
        absent: count(["absent"]), half_day: count(["half_day"]),
        avg_minutes: worked.length ? Math.round(worked.reduce((s, l) => s + (l.work_minutes ?? 0), 0) / worked.length) : 0,
      },
    };
  });
  return NextResponse.json({ month, from, to, today: istToday(), rows }, { headers: { "Cache-Control": "private, no-store" } });
}
