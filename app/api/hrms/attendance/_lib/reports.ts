import {readPages} from "@/app/api/hrms/attendance/_lib/pages";
import { NOT_FREELANCER, hasNoTimings } from "@/lib/hrms/people";
import { AUTO_DEDUCTION, REAL_LEAVE } from "@/lib/hrms/leave-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCycleRules, getDefaultShift, isDayOff, noPunchStatus, istToday, type Shift } from "./helpers";
import { cycleRange, nextDay } from "@/lib/hrms/cycle";

export interface MonthlyReportFilter {
  periods?: Record<string,{from:string;to:string}[]>;
  departmentId?: string | null;
  employeeIds?: string[] | null;
  /** Also list people who don't have to clock in. Naming someone in employeeIds always includes them. */
  includeNoTimings?: boolean;
}

export interface DayRecord {
  status: string;
  late_minutes: number;
  is_regularized: boolean;
  is_unpaid_leave: boolean;
  scheduled: boolean; missing: boolean;
  leaveDays: number; wfhDays: number;
  absenceDays: number; unpaidDays: number;
}

export interface EmployeeMonthlyReport {
  employee: {
    id: string;
    employee_code: string;
    designation: string | null;
    department: { id: string | null; name: string } | null;
    profile: { full_name: string; avatar_url: string | null } | null;
  };
  counts: Record<string, number>;
  /** dateStr -> day status/late info, only for days up to today (future days are omitted). */
  daily: Record<string, DayRecord>;
  leaveConflicts: string[];
  unresolvedLeave: string[];
  working_days: number;
  present_days: number;
  attendance_percentage: number;
  total_work_minutes: number;
  total_overtime_minutes: number;
  total_late_minutes: number;
  /** Approved-leave days whose leave type is marked unpaid (hr_leave_types.is_paid = false) — used for payroll LOP. */
  unpaid_leave_days: number;
  /** Unpaid days in total: unpaid leave, absences and half days. A paid half-day leave covers its half. */
  lop_days: number;
}

/**
 * Computes per-employee attendance counts/percentages/daily breakdown for a given
 * workspace + year/month, where the month is the company's cycle (see lib/hrms/cycle.ts). Shared by the Reports and Analytics endpoints.
 * For the current (in-progress) month, days after today (IST) are excluded from
 * counts/working_days so attendance percentage reflects only elapsed days.
 * Freelancers are never listed. People without timings are never absent, late or short of hours.
 */
export async function computeMonthlyReports(
  admin: SupabaseClient,
  workspaceId: string,
  year: number,
  month: number,
  filter: MonthlyReportFilter = {}
): Promise<EmployeeMonthlyReport[]> {
  const { from: monthStart, to: monthEnd } = cycleRange(year, month, (await getCycleRules(admin, workspaceId)).startDay);
  const today = istToday();
  const lastDate = today < monthEnd ? today : monthEnd;

  let employeeQuery = admin
    .from("hr_employees")
    .select("id, employee_code, designation, department_id, date_of_joining, date_of_exit, time_type, hr_departments!department_id(name), full_name, profiles(full_name, avatar_url)")
    .eq("workspace_id", workspaceId)
    .or(NOT_FREELANCER)
    .order("employee_code");
  // Payroll names the people it needs, including someone who left during the cycle.
  if (!filter.employeeIds) employeeQuery = employeeQuery.in("status", ["active", "on_notice"]);
  if (filter.departmentId) employeeQuery = employeeQuery.eq("department_id", filter.departmentId);
  if (filter.employeeIds) employeeQuery = employeeQuery.in("id", filter.employeeIds);

  const { data: found, error } = await employeeQuery;
  if (error) throw new Error(error.message);
  const employees = (found ?? []).filter((e) => filter.includeNoTimings || filter.employeeIds || !hasNoTimings(e));
  if ( employees.length === 0) return [];

  const employeeIds = employees.map((e) => e.id);

  const [attendanceRes, holidaysRes, leavesRes, assignmentsRes, defaultShift, kekaDeductionsRes] = await Promise.all([
    readPages(()=>admin.from("hr_attendance").select("employee_id, date, status, work_mode, check_in, check_out, work_minutes, overtime_minutes, late_minutes, is_regularized, source").eq("workspace_id", workspaceId).gte("date", monthStart).lte("date", monthEnd).in("employee_id", employeeIds)),
    readPages(()=>admin.from("hr_holidays").select("date, department_ids").neq("holiday_type", "optional").eq("workspace_id", workspaceId).gte("date", monthStart).lte("date", monthEnd)),
    readPages(()=>admin.from("hr_leave_applications").select("*, hr_leave_types(is_paid)").eq("workspace_id", workspaceId).eq("status", "approved").or(REAL_LEAVE).lte("from_date", monthEnd).gte("to_date", monthStart).in("employee_id", employeeIds)),
    readPages(()=>admin.from("hr_shift_assignments").select("employee_id, effective_from, effective_to, hr_shifts(*)").eq("workspace_id", workspaceId).lte("effective_from", monthEnd).or(`effective_to.is.null,effective_to.gte.${monthStart}`).in("employee_id", employeeIds).order("effective_from", { ascending: true })),
    getDefaultShift(admin, workspaceId),
    // Keka's own unpaid days (short hours or no attendance) for days Keka was keeping attendance.
    readPages(()=>admin.from("hr_leave_applications").select("employee_id, from_date, to_date, is_half_day").eq("workspace_id", workspaceId).eq("status", "approved").ilike("reason", `${AUTO_DEDUCTION}%`).lte("from_date", monthEnd).gte("to_date", monthStart).in("employee_id", employeeIds)),
  ]);
  const kekaDeductions = new Map<string, number>(); // employee|date -> days
  for (const d of (kekaDeductionsRes.data ?? []) as { employee_id: string; from_date: string; to_date: string; is_half_day: boolean | null }[]) {
    for (let day = d.from_date; day <= d.to_date; day = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10)) {
      kekaDeductions.set(`${d.employee_id}|${day}`, d.is_half_day ? 0.5 : 1);
    }
  }


  const attendanceByEmployee = new Map<string, Map<string, { status: string; work_mode:string|null; check_in:string|null; check_out:string|null; work_minutes: number; overtime_minutes: number; late_minutes: number; is_regularized: boolean; source: string | null }>>();
  for (const a of attendanceRes.data ?? []) {
    const map = attendanceByEmployee.get(a.employee_id) ?? new Map();
    map.set(a.date, { status: a.status, work_mode:a.work_mode, check_in:a.check_in, check_out:a.check_out, work_minutes: a.work_minutes ?? 0, overtime_minutes: a.overtime_minutes ?? 0, late_minutes: a.late_minutes ?? 0, is_regularized: !!a.is_regularized, source: a.source ?? null });
    attendanceByEmployee.set(a.employee_id, map);
  }

  const leavesByEmployee = new Map<string, { from_date: string; to_date: string; is_paid: boolean; half: boolean; unpaid: string[] }[]>();
  for (const l of (leavesRes.data ?? []) as unknown as Array<{ employee_id: string; from_date: string; to_date: string; is_half_day: boolean | null; unpaid_dates?: string[] | null; hr_leave_types: { is_paid: boolean } | { is_paid: boolean }[] | null }>) {
    const list = leavesByEmployee.get(l.employee_id) ?? [];
    const leaveType = Array.isArray(l.hr_leave_types) ? l.hr_leave_types[0] : l.hr_leave_types;
    list.push({ from_date: l.from_date, to_date: l.to_date, is_paid: leaveType?.is_paid ?? true, half: !!l.is_half_day, unpaid: l.unpaid_dates ?? [] });
    leavesByEmployee.set(l.employee_id, list);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const assignmentsByEmployee = new Map<string, any[]>();
  for (const a of (assignmentsRes.data ?? []) as Array<{ employee_id: string } & Record<string, unknown>>) {
    const list = assignmentsByEmployee.get(a.employee_id) ?? [];
    list.push(a);
    assignmentsByEmployee.set(a.employee_id, list);
  }

  const holidays = (holidaysRes.data ?? []) as { date: string; department_ids: string[] | null }[];
  const holidaysByDate = new Map<string, { department_ids: string[] | null }[]>();
  for (const h of holidays) {
    const list = holidaysByDate.get(h.date) ?? [];
    list.push({ department_ids: h.department_ids });
    holidaysByDate.set(h.date, list);
  }

  return employees.map((emp) => {
    const attendanceByDate = attendanceByEmployee.get(emp.id) ?? new Map();
    const leaves = leavesByEmployee.get(emp.id) ?? [];
    const assignments = assignmentsByEmployee.get(emp.id) ?? [];
    const noTimings = hasNoTimings(emp);

    const resolveShift = (dateStr: string): Shift | null => {
      const match = assignments.find(
        (a) => a.effective_from <= dateStr && (!a.effective_to || a.effective_to >= dateStr)
      );
      return (match?.hr_shifts as Shift) ?? defaultShift;
    };

    const counts: Record<string, number> = {
      present: 0, absent: 0, late: 0, half_day: 0, on_leave: 0, holiday: 0, weekend: 0, work_from_home: 0,
    };
    const daily: Record<string, DayRecord> = {};
    let totalWorkMinutes = 0;
    let totalOvertimeMinutes = 0;
    let totalLateMinutes = 0;
    let workingDays = 0;
    const leaveConflicts: string[] = [];
    const unresolvedLeave: string[] = [];
    let unpaidLeaveDays = 0;
    let lopDays = 0;
    // Days before joining or after leaving are not absences.
    const start = emp.date_of_joining && emp.date_of_joining > monthStart ? emp.date_of_joining : monthStart;
    const end = emp.date_of_exit && emp.date_of_exit < lastDate ? emp.date_of_exit : lastDate;

    const periods=filter.periods?.[emp.id];
    for (let dateStr = periods ? monthStart : start; dateStr <= (periods ? lastDate : end); dateStr = nextDay(dateStr)) {
      if(periods && !periods.some(p=>dateStr>=p.from && dateStr<=p.to))continue;
      const attendance = attendanceByDate.get(dateStr);
      const shift = resolveShift(dateStr);
      const isWeekendDay = isDayOff(shift, dateStr);
      const holidaysToday = holidaysByDate.get(dateStr) ?? [];
      const isHolidayDay = holidaysToday.some(
        (h) => !h.department_ids?.length || (!!emp.department_id && h.department_ids.includes(emp.department_id))
      );
      const matches = leaves.filter(l => l.from_date <= dateStr && l.to_date >= dateStr);
      const scheduled = !isWeekendDay && !isHolidayDay;
      const raw = attendance?.status;
      // Preserve the existing holiday/weekend rules. An explicit on_leave row can cover a counted day off.
      const leave = scheduled || raw === "on_leave" ? matches[0] : undefined;
      const leaveDays = !leave ? 0 : leave.half ? 0.5 : 1;
      let unpaidDays = leave && (!leave.is_paid || leave.unpaid.includes(dateStr)) ? leaveDays : 0;
      const worked = !!raw && ["present","late","half_day","work_from_home"].includes(raw);
      const punched = !!attendance?.check_in || !!attendance?.check_out || (attendance?.work_minutes ?? 0) > 0;
      const hasWork = worked || punched;
      const conflict = (leaveDays === 1 && hasWork) || (leaveDays > 0 && matches.length > 1)
        || (leaveDays === 0.5 && punched && raw === "absent");
      if (conflict) unresolvedLeave.push(dateStr);
      if (leave && (conflict || raw === "absent")) {
        leaveConflicts.push(dateStr+" ("+(matches.length>1 ? "overlapping approvals" : raw?.replaceAll("_"," ") ?? "work recorded")+")");
      }
      const status = leaveDays === 1 ? "on_leave" :
        raw ?? noPunchStatus({isHoliday:isHolidayDay,isWeekend:isWeekendDay,isOnLeave:!!leave});
      if (scheduled) workingDays++;
      if (noTimings && !leave && ["absent", "half_day", "late"].includes(status)) continue;
      if (status in counts) counts[status]++;

      if (attendance) {
        totalWorkMinutes += attendance.work_minutes;
        totalOvertimeMinutes += attendance.overtime_minutes;
        totalLateMinutes += attendance.late_minutes;
      }

      // A half-day marker describes the time already covered by a half-day leave.
      // A confirmed absence can only consume the remaining portion of the day.
      const available = 1 - leaveDays;
      const missing = !noTimings && scheduled && ((!attendance && !leave) ||
        (leaveDays===0.5 && !hasWork && (!raw || raw==="on_leave")));
      const absenceDays = noTimings ? 0 : missing || status==="absent" ? available :
        status==="half_day" && !leave ? 0.5 : 0;
      const remote = raw==="work_from_home" || attendance?.work_mode==="work_from_home";
      const wfhDays = remote && !noTimings && (worked || (raw==="on_leave" && punched && leaveDays===0.5))
        ? Math.min(available,raw==="half_day"?0.5:1) : 0;
      // A day Keka kept (imported, not corrected here since) keeps Keka's own unpaid deduction,
      // e.g. "minimum effective hours not logged". Days from our scanner follow our rules instead.
      // A half-day leave can sit next to Keka's half-day deduction, so only the rest of the day is used.
      const kekaDays = scheduled && available > 0 && !noTimings && absenceDays === 0 && attendance?.source === "import" && !attendance.is_regularized
        ? kekaDeductions.get(`${emp.id}|${dateStr}`) ?? 0 : 0;
      if (kekaDays) unpaidDays += Math.min(available, kekaDays);
      unpaidLeaveDays += unpaidDays;
      lopDays += absenceDays + unpaidDays;
      daily[dateStr] = {scheduled, missing, status, leaveDays, wfhDays,
        late_minutes:attendance?.late_minutes??0, is_regularized:attendance?.is_regularized??false,
        is_unpaid_leave:unpaidDays>0, absenceDays, unpaidDays};
    }


    const presentDays = counts.present + counts.late + counts.half_day + counts.work_from_home;
    const attendancePercentage = noTimings ? 100 : workingDays > 0 ? Math.round((presentDays / workingDays) * 1000) / 10 : 0;

    return {
      employee: {
        id: emp.id,
        employee_code: emp.employee_code,
        designation: emp.designation,
        department: emp.department_id ? { id: emp.department_id, name: (emp.hr_departments as unknown as { name: string } | null)?.name ?? "" } : null,
        profile: (emp.profiles ?? (emp.full_name ? { full_name: emp.full_name, avatar_url: null } : null)) as unknown as { full_name: string; avatar_url: string | null } | null,
      },
      counts,
      daily,
      leaveConflicts,
      unresolvedLeave,
      working_days: workingDays,
      present_days: presentDays,
      attendance_percentage: attendancePercentage,
      total_work_minutes: totalWorkMinutes,
      total_overtime_minutes: totalOvertimeMinutes,
      total_late_minutes: totalLateMinutes,
      unpaid_leave_days: unpaidLeaveDays,
      lop_days: lopDays,
    };
  });
}
