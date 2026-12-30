import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, istToday, isValidDateString, isDayOff, getActiveShifts, timeToMinutes, tsToISTMinutes, type Shift } from "../_lib/helpers";
import { NO_TIMINGS, NOT_FREELANCER } from "@/lib/hrms/people";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";

/**
 * GET ?date=: one row for every active employee on a day, whether or not they punched.
 * HR and the CEO see everyone; a team lead sees their direct reports.
 */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const hr = isHR(ctx.role);
  if (!hr && ctx.role !== "team_lead") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const date = request.nextUrl.searchParams.get("date") ?? istToday();
  if (!isValidDateString(date)) return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  const db = adminClient(), ws = ctx.workspaceId;

  let people = db.from("hr_employees")
    .select("id, employee_code, full_name, designation, time_type, date_of_joining, date_of_exit, reporting_manager_id, profiles(full_name, avatar_url)")
    .eq("workspace_id", ws).in("status", ["active", "on_notice"]).or(NOT_FREELANCER);
  if (!hr) people = people.eq("reporting_manager_id", ctx.employeeId ?? "00000000-0000-0000-0000-000000000000");
  const [emps, att, leaves, holidays, shifts, assigned] = await Promise.all([
    people.limit(2000),
    db.from("hr_attendance")
      .select("id, employee_id, status, check_in, check_out, source, check_in_source, check_out_source, check_in_location, check_out_location, work_minutes, late_minutes, early_leave_reason, work_mode, staff_reason, staff_reason_at, reason_seen_at, excused_at, excused_from, regularization_reason, hr_shifts(code)")
      .eq("workspace_id", ws).eq("date", date),
    db.from("hr_leave_applications").select("employee_id, is_half_day, hr_leave_types(name)")
      .eq("workspace_id", ws).eq("status", "approved").or(REAL_LEAVE).lte("from_date", date).gte("to_date", date),
    db.from("hr_holidays").select("name, holiday_type").eq("workspace_id", ws).eq("date", date).neq("holiday_type", "optional"),
    getActiveShifts(db, ws),
    db.from("hr_shift_assignments").select("employee_id, effective_from, hr_shifts(*)")
      .eq("workspace_id", ws).lte("effective_from", date).or(`effective_to.is.null,effective_to.gte.${date}`).order("effective_from", { ascending: false }),
  ]);
  if (emps.error || att.error) return NextResponse.json({ error: (emps.error ?? att.error)!.message }, { status: 500 });

  const byEmp = new Map((att.data ?? []).map((a) => [a.employee_id, a]));
  const leaveBy = new Map((leaves.data ?? []).map((l) => [l.employee_id, l]));
  const shiftBy = new Map<string, Shift>();
  for (const a of assigned.data ?? []) if (!shiftBy.has(a.employee_id) && a.hr_shifts) shiftBy.set(a.employee_id, a.hr_shifts as unknown as Shift);
  const fallback = (shifts as Shift[]).find((s) => (s as Shift & { is_default?: boolean }).is_default) ?? (shifts as Shift[])[0] ?? null;
  const holiday = holidays.data?.[0]?.name ?? null;
  const today = istToday();

  const rows = (emps.data ?? [])
    // The CEOs have no timings: they show only on a day they actually punched.
    .filter((e) => e.time_type !== NO_TIMINGS || !!byEmp.get(e.id)?.check_in)
    .filter((e) => (!e.date_of_joining || e.date_of_joining <= date) && (!e.date_of_exit || e.date_of_exit >= date))
    .map((e) => {
      const a = byEmp.get(e.id), leave = leaveBy.get(e.id), shift = shiftBy.get(e.id) ?? fallback;
      const p = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles) as { full_name?: string; avatar_url?: string } | null;
      // With no attendance row, say why: leave, holiday, day off, not in yet (today) or absent.
      const status = a?.status ?? (leave && !leave.is_half_day ? "on_leave" : holiday ? "holiday" : isDayOff(shift, date) ? "weekend" : date === today ? "not_in" : date > today ? "upcoming" : "absent");
      const inLoc = a?.check_in_location as { request?: string; zone?: string; place?: string; latitude?: number } | null;
      const wfhRequest = inLoc?.request === "wfh";
      // Minutes after the shift start (plus grace): Keka days don't carry a late flag of their own.
      let lateBy = 0;
      if (a?.check_in && shift?.start_time && !wfhRequest) {
        const m = tsToISTMinutes(a.check_in) - timeToMinutes(shift.start_time);
        lateBy = m > (shift.grace_period_minutes ?? 0) ? m : 0;
      }
      const remote = !!a?.check_in && !wfhRequest && inLoc?.zone !== "office" &&
        (["web", "mobile"].includes(a.check_in_source ?? "") || /remote|web clock/i.test(inLoc?.place ?? ""));
      return {
        late_by: lateBy, wfh_request: wfhRequest, remote, wfh: !!a?.check_in && (wfhRequest || a.work_mode === "work_from_home"),
        id: a?.id ?? `none:${e.id}`, record_id: a?.id ?? null, employee_id: e.id, date, status,
        check_in: a?.check_in ?? null, check_out: a?.check_out ?? null, source: a?.source ?? null,
        check_in_source: a?.check_in_source ?? null, check_out_source: a?.check_out_source ?? null,
        check_in_location: a?.check_in_location ?? null, check_out_location: a?.check_out_location ?? null,
        work_minutes: a?.work_minutes ?? null, late_minutes: a?.late_minutes ?? null, early_leave_reason: a?.early_leave_reason ?? null,
        work_mode: a?.work_mode ?? null, staff_reason: a?.staff_reason ?? null, staff_reason_at: a?.staff_reason_at ?? null,
        reason_seen: !!a?.reason_seen_at, excused: !!a?.excused_at, excused_from: a?.excused_from ?? null, excuse_reason: a?.excused_at ? a?.regularization_reason ?? null : null,
        leave_name: leave ? ((leave.hr_leave_types as unknown as { name?: string } | null)?.name ?? "Leave") + (leave.is_half_day ? " (half day)" : "") : null,
        holiday, hr_shifts: a?.hr_shifts ?? (shift ? { code: (shift as Shift & { code?: string }).code ?? null } : null),
        hr_employees: { employee_code: e.employee_code, designation: e.designation, full_name: e.full_name, profiles: p },
      };
    });
  return NextResponse.json({ rows }, { headers: { "Cache-Control": "private, no-store" } });
}
