import { approversFor, readApprovers, scopeOf } from "@/lib/hrms/approvers";
import {payrollLock} from "../attendance/_lib/payroll-lock";
import { isFreelancer } from "@/lib/hrms/people";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getActiveShift, getAuthContext, getCycleRules, isHR, isValidDateString, isMonthClosed, istToday } from "../attendance/_lib/helpers";
import { daysIn, nextDay } from "@/lib/hrms/cycle";
import { dayRange, daysText, notifyHR, notifyUsers } from "../attendance/_lib/notifications";
import { COMP_OFF_CODE, PENDING_STATUSES, adjustBalance, checkBalance, countLeaveDays, ensureYearBalances, genderFits, leaveYear, markAttendanceOnLeave, notifyTeamOfLeave } from "./_lib";

/** How many leave requests are waiting for the signed-in person to decide (the number next to "Leaves"). */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  let q = admin.from("hr_leave_applications").select("id, hr_employees!employee_id!inner(reporting_manager_id)", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId);
  if (isHR(ctx.role)) q = q.in("status", PENDING_STATUSES);
  else {
    // Backup approvers the CEO chose count their departments' requests (never a super admin's).
    const scope = scopeOf(await readApprovers(admin, ctx.workspaceId), ctx.employeeId);
    if (!scope.all && !scope.departments.length) return NextResponse.json({ pending: 0 });
    let d = admin.from("hr_leave_applications").select("id, hr_employees!employee_id!inner(department_id, profiles(role))")
      .eq("workspace_id", ctx.workspaceId).in("status", PENDING_STATUSES).or(REAL_LEAVE).neq("employee_id", ctx.employeeId!).limit(500);
    if (!scope.all) d = d.in("hr_employees.department_id", scope.departments);
    const { data } = await d;
    const role = (e: unknown) => { const x = Array.isArray(e) ? e[0] : e; const p = x?.profiles; return (Array.isArray(p) ? p[0] : p)?.role; };
    return NextResponse.json({ pending: (data ?? []).filter((l) => role(l.hr_employees) !== "super_admin").length });
  }
  // Nobody decides their own leave.
  if (ctx.employeeId) q = q.neq("employee_id", ctx.employeeId);
  return NextResponse.json({ pending: (await q).count ?? 0 });
}

/**
 * Apply for leave. Employees apply for themselves; HR may apply on behalf of anyone.
 * Status, day count and balance checks are decided here, never by the browser.
 * With `preview: true` nothing is saved: it only answers how many days the request takes.
 */
export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const hr = isHR(ctx.role);
  const admin = adminClient();

  const body = await request.json().catch(() => ({}));
  const employeeId: string | null = hr && body.employee_id ? body.employee_id : ctx.employeeId;
  // The CEOs have no leave of their own to apply for.
  if (ctx.isHead && employeeId && employeeId === ctx.employeeId) return NextResponse.json({ error: "CEOs don't apply for leave" }, { status: 400 });
  if (!employeeId) return NextResponse.json({ error: "Your account is not linked to an employee record. Ask HR to add you." }, { status: 400 });

  const from: string = body.from_date ?? "";
  const isHalfDay = !!body.is_half_day;
  const to: string = isHalfDay ? from : body.to_date || from;
  if (!isValidDateString(from) || !isValidDateString(to)) return NextResponse.json({ error: "Invalid dates" }, { status: 400 });
  if (to < from) return NextResponse.json({ error: "End date is before start date" }, { status: 400 });
  if (await isMonthClosed(admin, ctx.workspaceId, from)) {
    return NextResponse.json({ error: "Attendance for that month is closed. Contact HR." }, { status: 409 });
  }

  const [{ data: employee }, { data: leaveType }] = await Promise.all([
    admin.from("hr_employees").select("id, user_id, reporting_manager_id, status, gender, employment_type, full_name, date_of_joining, probation_end_date, in_probation, profiles(full_name)")
      .eq("id", employeeId).eq("workspace_id", ctx.workspaceId).maybeSingle(),
    admin.from("hr_leave_types").select("*").eq("id", body.leave_type_id ?? "").eq("workspace_id", ctx.workspaceId).maybeSingle(),
  ]);
  if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  if (isFreelancer(employee)) return NextResponse.json({ error: "Freelancers don't have leave here" }, { status: 400 });
  if (!leaveType) return NextResponse.json({ error: "Select a valid leave type" }, { status: 400 });
  if (leaveType.is_active === false) return NextResponse.json({ error: `${leaveType.name} is not in use` }, { status: 400 });
  if (!["active", "on_notice"].includes(employee.status)) return NextResponse.json({ error: "This person has left, so leave can't be added" }, { status: 400 });
  if (!genderFits(leaveType.applicable_gender, employee.gender)) {
    return NextResponse.json({ error: `${leaveType.name} is ${String(leaveType.applicable_gender).replace("_", " ")}. Check the gender on the employee's profile.` }, { status: 400 });
  }

  if (leaveType.max_consecutive_days && !isHalfDay) {
    const span = (new Date(to).getTime() - new Date(from).getTime()) / 86400000 + 1;
    if (span > Number(leaveType.max_consecutive_days)) {
      return NextResponse.json({ error: `${leaveType.name} allows at most ${leaveType.max_consecutive_days} consecutive days` }, { status: 400 });
    }
  }
  // HR can add leave for someone else at any time; for your own leave the notice always counts.
  const forSomeoneElse = hr && employeeId !== ctx.employeeId;
  // During probation only some leave is given (Sick, and Menstrual for women).
  const probationEnd = employee.probation_end_date ? String(employee.probation_end_date).slice(0, 10) : null;
  if (leaveType.allowed_in_probation === false && employee.in_probation) {
    return NextResponse.json({ error: `${leaveType.name} starts after your probation is confirmed. During probation you can take Sick Leave or Unpaid Leave.` }, { status: 400 });
  }
  if (leaveType.allowed_in_probation === false && probationEnd && from <= probationEnd) {
    return NextResponse.json({ error: `${leaveType.name} starts after probation ends (${dayRange(probationEnd, probationEnd)}). During probation you can take Sick Leave or Unpaid Leave.` }, { status: 400 });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!forSomeoneElse && !body.preview && reason.length < 3) return NextResponse.json({ error: "Write the reason for the leave" }, { status: 400 });
  const today = istToday();
  if (!forSomeoneElse && from < today) {
    const back = daysIn(from, today) - 1, allowed = Number(leaveType.past_days_allowed ?? 0);
    if (back > allowed) {
      return NextResponse.json({ error: allowed > 0
        ? `${leaveType.name} can be applied for at most ${daysText(allowed).toLowerCase()} back. Ask HR for older dates.`
        : `${leaveType.name} can't be applied for past dates. Ask HR, or send an attendance correction.` }, { status: 400 });
    }
  }
  // Same-day leave (Sick Leave) has to be asked for some hours before the shift starts.
  if (!forSomeoneElse && from === today && Number(leaveType.min_notice_hours ?? 0) > 0) {
    const shift = await getActiveShift(admin, ctx.workspaceId, employeeId, from);
    const start = String(shift?.start_time ?? "").match(/^(\d{2}):(\d{2})/);
    if (start) {
      const hours = Number(leaveType.min_notice_hours);
      const latest = Number(start[1]) * 60 + Number(start[2]) - hours * 60;
      const ist = new Date(Date.now() + 330 * 60000);
      if (ist.getUTCHours() * 60 + ist.getUTCMinutes() > latest) {
        const hhmm = `${String(Math.floor(Math.max(0, latest) / 60)).padStart(2, "0")}:${String(Math.max(0, latest) % 60).padStart(2, "0")}`;
        return NextResponse.json({ error: `${leaveType.name} for today has to be applied for ${hours} hours before your shift starts (by ${hhmm}). Ask HR to add it.` }, { status: 400 });
      }
    }
  }
  if (!forSomeoneElse && Number(leaveType.min_advance_notice_days) > 0) {
    const earliest = nextDay(istToday(), Number(leaveType.min_advance_notice_days));
    if (from < earliest) {
      return NextResponse.json({ error: `${leaveType.name} has to be applied for at least ${daysText(leaveType.min_advance_notice_days).toLowerCase()} before. The earliest date now is ${dayRange(earliest, earliest)}` }, { status: 400 });
    }
  }

  const { days, dates } = await countLeaveDays(admin, ctx.workspaceId, leaveType, from, to, isHalfDay, employeeId);
  if (days <= 0) return NextResponse.json({ error: "The selected dates are all days off or holidays" }, { status: 400 });

  // No overlapping active request
  const { data: overlap } = await admin.from("hr_leave_applications").select("id")
    .eq("employee_id", employeeId).in("status", [...PENDING_STATUSES, "approved"]).or(REAL_LEAVE)
    .lte("from_date", to).gte("to_date", from).limit(1);
  if (overlap?.length) return NextResponse.json({ error: "You already have leave applied for some of these dates" }, { status: 409 });

  const year = leaveYear(leaveType.accrual_type, from, await getCycleRules(admin, ctx.workspaceId));
  { const blocked=await payrollLock(admin,ctx.workspaceId,employeeId,from,to); if(blocked)return blocked; }
  await ensureYearBalances(admin, ctx.workspaceId, from, [employeeId]);
  const [split, { data: policy }] = await Promise.all([
    checkBalance(admin, ctx.workspaceId, leaveType, employeeId, dates, isHalfDay),
    admin.from("hr_employee_leave_policy").select("policy_id").eq("employee_id", employeeId).eq("is_active", true).limit(1).maybeSingle(),
  ]);
  const { data: rule } = policy
    ? await admin.from("hr_leave_policy_rules").select("approval_required").eq("policy_id", policy.policy_id).eq("leave_type_id", leaveType.id).maybeSingle()
    : { data: null };
  const { available, unpaidDays, unpaidDates, longLeave } = split;
  if (split.error) return NextResponse.json({ error: split.error, days, available }, { status: 400 });
  if (!leaveType.allow_negative_balance) {
    // No balance row: fine for leave without a quota (e.g. unpaid), not for comp-off or a type outside their policy.
    if (!split.hasBalance && (leaveType.code === COMP_OFF_CODE || (policy && !rule && Number(leaveType.days_per_year) > 0))) {
      return NextResponse.json({ error: leaveType.code === COMP_OFF_CODE ? "No comp-off earned yet" : `${leaveType.name} is not part of this person's leave policy` }, { status: 400 });
    }
  }
  if (body.preview) return NextResponse.json({ days, available, unpaid_days: unpaidDays, long_leave: longLeave });

  // approval_levels: none | l1_only (manager) | l1_and_l2 (manager → HR) | l2_only (HR)
  const levels: string = leaveType.approval_levels ?? (leaveType.requires_approval ? "l1_only" : "none");
  const autoApprove = levels === "none" || !leaveType.requires_approval || rule?.approval_required === false || (ctx.role==="super_admin" && body.employee_id && body.employee_id !== ctx.employeeId);
  // Only HR and the CEO decide leave, so every request waits for them directly.
  const pendingStatus = "pending_l2";
  const now = new Date().toISOString();
  const { data: app, error } = await admin.from("hr_leave_applications").insert({
    workspace_id: ctx.workspaceId,
    employee_id: employeeId,
    leave_type_id: leaveType.id,
    from_date: from,
    to_date: to,
    days_count: days,
    unpaid_days: unpaidDays,
    unpaid_dates: unpaidDates,
    long_leave: longLeave,
    is_half_day: isHalfDay,
    half_day_date: isHalfDay ? from : null,
    half_day_session: isHalfDay ? body.half_day_session ?? null : null,
    reason: reason || null,
    notify_team_members: !!body.notify_team_members,
    status: autoApprove ? "approved" : pendingStatus,
    approved_by: autoApprove ? ctx.userId : null,
    approved_at: autoApprove ? now : null,
  }).select("id, status").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const name = (Array.isArray(employee.profiles) ? employee.profiles[0] : employee.profiles)?.full_name ?? "An employee";
  const what = `${daysText(days)} of ${leaveType.name}, ${dayRange(from, to)}${unpaidDays && leaveType.is_paid ? ` (${daysText(unpaidDays).toLowerCase()} unpaid)` : ""}`;
  const link = { entity_type: "leave_application", entity_id: app.id as string };
  if (autoApprove) {
    await adjustBalance(admin, employeeId, leaveType.id, year, { used: days - unpaidDays });
    await markAttendanceOnLeave(admin, ctx.workspaceId, employeeId, dates);
    await notifyHR(admin, ctx.workspaceId, { type: "leave_request", title: `${name} is on leave`, body: `${what} (approved automatically)`, ...link }, [ctx.userId, employee.user_id]).catch(() => {});
    if (employee.user_id !== ctx.userId) {
      await notifyUsers(admin, ctx.workspaceId, [employee.user_id], { type: "leave_decision", title: "Leave added for you", body: what, ...link }).catch(() => {});
    }
    if (body.notify_team_members) await notifyTeamOfLeave(admin, ctx.workspaceId, employeeId, name, dayRange(from, to), app.id, [ctx.userId]).catch(() => {});
  } else {
    await adjustBalance(admin, employeeId, leaveType.id, year, { pending: days - unpaidDays });
    // Every super admin and HR person hears about every request, whoever approves it first.
    const notice = { type: "leave_request" as const, title: `${name} asked for leave`, body: `${what}${body.reason ? `. Reason: ${String(body.reason).trim().slice(0, 200)}` : ""}`, ...link };
    const { data: mgr } = employee.reporting_manager_id
      ? await admin.from("hr_employees").select("user_id").eq("id", employee.reporting_manager_id).maybeSingle()
      : { data: null };
    // The backup approvers the CEO chose for this department hear about it too; whoever acts first decides.
    const { data: dep } = await admin.from("hr_employees").select("department_id").eq("id", employeeId).maybeSingle();
    const backupIds = approversFor(await readApprovers(admin, ctx.workspaceId), dep?.department_id).filter((id) => id !== employeeId);
    const { data: backups } = backupIds.length
      ? await admin.from("hr_employees").select("user_id").eq("workspace_id", ctx.workspaceId).in("id", backupIds)
      : { data: [] as { user_id: string | null }[] };
    await notifyHR(admin, ctx.workspaceId, notice, [ctx.userId, mgr?.user_id]).catch(() => {});
    await notifyUsers(admin, ctx.workspaceId, [mgr?.user_id, ...(backups ?? []).map((b) => b.user_id)], notice, [ctx.userId]).catch(() => {});
  }

  // People the applicant chose to tell (teammates, a client lead...). They only get a heads-up.
  const tellIds = Array.isArray(body.notify_ids) ? [...new Set((body.notify_ids as unknown[]).map(String))].slice(0, 15) : [];
  if (tellIds.length) {
    const { data: tell } = await admin.from("hr_employees").select("user_id").eq("workspace_id", ctx.workspaceId)
      .in("status", ["active", "on_notice"]).in("id", tellIds).neq("id", employeeId);
    await notifyUsers(admin, ctx.workspaceId, (tell ?? []).map((t) => t.user_id), {
      type: "leave_decision", title: autoApprove ? `${name} will be on leave` : `${name} applied for leave`, body: dayRange(from, to), ...link,
    }, [ctx.userId, employee.user_id]).catch(() => {});
  }

  return NextResponse.json({ application: app, days, unpaid_days: unpaidDays });
}
