import { approversFor, readApprovers } from "@/lib/hrms/approvers";
import {payrollLock} from "../../attendance/_lib/payroll-lock";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, getCycleRules, isHR, istToday, writeAuditLog } from "../../attendance/_lib/helpers";
import { dayRange, daysText, employeeName, notifyHR, notifyUsers } from "../../attendance/_lib/notifications";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { isValidDateString } from "../../attendance/_lib/helpers";
import { PENDING_STATUSES, checkBalance, ensureYearBalances, adjustBalance, clearAttendanceOnLeave, countLeaveDays, leaveYear, markAttendanceOnLeave, notifyTeamOfLeave, paidDays } from "../_lib";

type Params = { params: Promise<{ id: string }> };

/**
 * POST { action: "approve" | "reject" | "cancel", reason? }
 *  - approve/reject: another super admin
 *  - cancel: the applicant (pending, or approved leave not yet started) or HR
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();

  const body = await request.json().catch(() => ({}));
  const action = body.action as string;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";

  const { data: leave } = await admin.from("hr_leave_applications")
    .select("*, hr_leave_types(name, accrual_type, weekends_counted, holidays_counted, sandwich_rule, approval_levels), employee:hr_employees!employee_id(id, user_id, reporting_manager_id, department_id, profiles(role))")
    .eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!leave) return NextResponse.json({ error: "Leave application not found" }, { status: 404 });

  const emp = leave.employee as { id: string; user_id: string | null; reporting_manager_id: string | null; department_id: string | null; profiles: { role?: string } | { role?: string }[] | null };
  const isOwn = !!ctx.employeeId && emp.id === ctx.employeeId;
  const hr = isHR(ctx.role);
  const year = leaveYear(leave.hr_leave_types?.accrual_type, leave.from_date, await getCycleRules(admin, ctx.workspaceId));
  const days = Number(leave.days_count);
  const fromBalance = paidDays(leave); // the rest of the request is unpaid
  const now = new Date().toISOString();
  const who = await employeeName(admin, emp.id);
  const what = `${daysText(days)} of ${leave.hr_leave_types?.name ?? "leave"}, ${dayRange(leave.from_date, leave.to_date)}`;
  const link = { entity_type: "leave_application", entity_id: id };

  if (action === "approve" || action === "reject") {
    if (!PENDING_STATUSES.includes(leave.status)) return NextResponse.json({ error: "This request has already been decided" }, { status: 409 });
    const atL2 = leave.status === "pending_l2";
    // The CEOs decide every request; the backup approvers they chose decide their departments' staff (never a super admin's).
    const applicantRole = (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles)?.role;
    const delegate = !!ctx.employeeId && applicantRole !== "super_admin"
      && approversFor(await readApprovers(admin, ctx.workspaceId), emp.department_id).includes(ctx.employeeId);
    const allowed = !isOwn && (ctx.role === "super_admin" || delegate);
    if (!allowed) return NextResponse.json({ error: "You can't decide this leave request" }, { status: 403 });
    if (action === "reject" && !reason) return NextResponse.json({ error: "A reason is required to reject" }, { status: 400 });

  if(action==="approve"){ const blocked=await payrollLock(admin,ctx.workspaceId,emp.id,leave.from_date,leave.to_date); if(blocked)return blocked; }
    const level = atL2 ? { approver_l2_id: ctx.userId, approver_l2_at: now } : { approver_l1_id: ctx.userId, approver_l1_at: now };
    const update = action === "approve"
      ? { status: "approved", approved_by: ctx.userId, approved_at: now, ...level, updated_at: now }
      : { status: "rejected", rejection_reason: reason, ...(atL2 ? { l2_rejection_reason: reason } : { l1_rejection_reason: reason }), ...level, updated_at: now };
    const { data: decision,error } = await admin.from("hr_leave_applications").update(update)
      .eq("id", id).eq("workspace_id",ctx.workspaceId).eq("status",leave.status).select("id").maybeSingle();
    if (!error && !decision) return NextResponse.json({error:"Leave changed. Reload first."},{status:409});
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    if (action === "approve") {
      await adjustBalance(admin, emp.id, leave.leave_type_id, year, { pending: -fromBalance, used: fromBalance });
      const { dates } = await countLeaveDays(admin, ctx.workspaceId, leave.hr_leave_types ?? {}, leave.from_date, leave.to_date, leave.is_half_day, emp.id);
      await markAttendanceOnLeave(admin, ctx.workspaceId, emp.id, dates);
    } else {
      await adjustBalance(admin, emp.id, leave.leave_type_id, year, { pending: -fromBalance });
    }

    const done = action === "approve" ? "approved" : "rejected";
    const because = action === "reject" ? `. Reason: ${reason}` : "";
    await notifyUsers(admin, ctx.workspaceId, [emp.user_id], { type: "leave_decision", title: `Your leave was ${done}`, body: `${what}${because}`, ...link }, [ctx.userId]).catch(() => {});
    await notifyHR(admin, ctx.workspaceId, { type: "leave_decision", title: `${who}'s leave was ${done}`, body: `${what}${because}`, ...link }, [ctx.userId, emp.user_id]).catch(() => {});
    if (action === "approve" && leave.notify_team_members) {
      await notifyTeamOfLeave(admin, ctx.workspaceId, emp.id, who, dayRange(leave.from_date, leave.to_date), id, [ctx.userId]).catch(() => {});
    }
  } else if (action === "edit") {
    // The CEO changes a pending request (type, dates, half day) before deciding it.
    if (ctx.role !== "super_admin" || isOwn) return NextResponse.json({ error: "Only Ritesh can change this request" }, { status: 403 });
    if (!PENDING_STATUSES.includes(leave.status)) return NextResponse.json({ error: "Only a pending request can be changed" }, { status: 409 });
    const from = String(body.from_date ?? ""), half = !!body.is_half_day;
    const to = half ? from : String(body.to_date ?? "");
    if (!isValidDateString(from) || !isValidDateString(to) || to < from) return NextResponse.json({ error: "Choose valid dates" }, { status: 400 });
    const { data: type } = await admin.from("hr_leave_types").select("*").eq("id", body.leave_type_id ?? "").eq("workspace_id", ctx.workspaceId).maybeSingle();
    if (!type || type.is_active === false) return NextResponse.json({ error: "Choose a leave type in use" }, { status: 400 });
    const { days: newDays, dates } = await countLeaveDays(admin, ctx.workspaceId, type, from, to, half, emp.id);
    if (newDays <= 0) return NextResponse.json({ error: "The selected dates are all days off or holidays" }, { status: 400 });
    const { data: overlap } = await admin.from("hr_leave_applications").select("id")
      .eq("employee_id", emp.id).neq("id", id).in("status", [...PENDING_STATUSES, "approved"]).or(REAL_LEAVE)
      .lte("from_date", to).gte("to_date", from).limit(1);
    if (overlap?.length) return NextResponse.json({ error: "They already have leave on some of these dates" }, { status: 409 });
    { const blocked = await payrollLock(admin, ctx.workspaceId, emp.id, from, to); if (blocked) return blocked; }
    const cycle = await getCycleRules(admin, ctx.workspaceId);
    const newYear = leaveYear(type.accrual_type, from, cycle);
    await ensureYearBalances(admin, ctx.workspaceId, from, [emp.id]);
    // Release this request's own pending days first, so the balance check doesn't count them twice.
    await adjustBalance(admin, emp.id, leave.leave_type_id, year, { pending: -fromBalance });
    const split = await checkBalance(admin, ctx.workspaceId, type, emp.id, dates, half);
    if (split.error) {
      await adjustBalance(admin, emp.id, leave.leave_type_id, year, { pending: fromBalance });
      return NextResponse.json({ error: split.error }, { status: 400 });
    }
    let q = admin.from("hr_leave_applications").update({
      leave_type_id: type.id, from_date: from, to_date: to, days_count: newDays,
      unpaid_days: split.unpaidDays, unpaid_dates: split.unpaidDates, long_leave: split.longLeave,
      is_half_day: half, half_day_date: half ? from : null,
      half_day_session: half ? (body.half_day_session === "second_half" ? "second_half" : "first_half") : null,
      updated_at: now,
    }).eq("id", id).eq("workspace_id", ctx.workspaceId).eq("status", leave.status);
    q = leave.updated_at ? q.eq("updated_at", leave.updated_at) : q.is("updated_at", null);
    const { data: changed, error } = await q.select("id").maybeSingle();
    if (error || !changed) {
      await adjustBalance(admin, emp.id, leave.leave_type_id, year, { pending: fromBalance });
      return NextResponse.json({ error: error?.message ?? "Leave changed. Reload first." }, { status: error ? 400 : 409 });
    }
    await adjustBalance(admin, emp.id, type.id, newYear, { pending: newDays - split.unpaidDays });
    const nowWhat = `${daysText(newDays)} of ${type.name}, ${dayRange(from, to)}`;
    await notifyUsers(admin, ctx.workspaceId, [emp.user_id], { type: "leave_decision", title: "Your leave request was changed", body: `Now: ${nowWhat} (was ${what})`, ...link }, [ctx.userId]).catch(() => {});
  } else if (action === "cancel") {
    const started = leave.from_date <= istToday();
    const ownCancellable = isOwn && (PENDING_STATUSES.includes(leave.status) || (leave.status === "approved" && !started));
    if (!hr && !ownCancellable) return NextResponse.json({ error: "This leave can no longer be cancelled" }, { status: 403 });
    if (!PENDING_STATUSES.includes(leave.status) && leave.status !== "approved") {
      return NextResponse.json({ error: "Only pending or approved leave can be cancelled" }, { status: 409 });
    }

    if(leave.status==="approved"){const blocked=await payrollLock(admin,ctx.workspaceId,emp.id,leave.from_date,leave.to_date); if(blocked)return blocked;}
    const { data: cancelled,error } = await admin.from("hr_leave_applications").update({
      status: "cancelled", cancelled_by: ctx.userId, cancelled_at: now, cancel_reason: reason || null, updated_at: now,
    }).eq("id", id).eq("workspace_id",ctx.workspaceId).eq("status",leave.status).select("id").maybeSingle();
    if (!error && !cancelled) return NextResponse.json({error:"Leave changed. Reload first."},{status:409});
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    if (leave.status === "approved") {
      await adjustBalance(admin, emp.id, leave.leave_type_id, year, { used: -fromBalance });
      await clearAttendanceOnLeave(admin, emp.id, leave.from_date, leave.to_date);
    } else {
      await adjustBalance(admin, emp.id, leave.leave_type_id, year, { pending: -fromBalance });
    }
    const because = reason ? `. Reason: ${reason}` : "";
    await notifyHR(admin, ctx.workspaceId, { type: "leave_request", title: `${who}'s leave was cancelled`, body: `${what}${because}`, ...link }, [ctx.userId, emp.user_id]).catch(() => {});
    await notifyUsers(admin, ctx.workspaceId, [emp.user_id], { type: "leave_decision", title: "Your leave was cancelled", body: `${what}${because}`, ...link }, [ctx.userId]).catch(() => {});
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  await writeAuditLog(admin, ctx.workspaceId, {
    entity_type: "leave_application", entity_id: id, action, description: reason || null, performed_by: ctx.userId,
  }).catch(() => {});
  return NextResponse.json({ ok: true });
}
