import { NextResponse } from "next/server";
import { isComingSoonApp } from "@/lib/rbac/modules";
import type { UserRole } from "@/types";
import { adminClient, getAuthContext, isMonthClosed, istToday } from "../_lib/helpers";
import { nextDay } from "@/lib/hrms/cycle";
import { leaveTime } from "../_lib/notices";

/** The half-day notice only asks about today: a reason can only be given on the day itself. */
const LOOK_BACK_DAYS = 0;

/**
 * The signed-in person's recent half days, for the half-day notice. Each one says whether a reason
 * was already sent to the CEO (a message, or an older correction request) and what was decided.
 * Empty for the CEOs, for people without timings and while HRMS is not open to this person.
 */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.employeeId || ctx.isHead || isComingSoonApp("hrms", ctx.role as UserRole, ctx.userId)) return NextResponse.json({ days: [] });
  const admin = adminClient();
  const today = istToday();
  // Half days, and absent days when they did come in (left before the half-day time).
  const { data: rows } = await admin.from("hr_attendance").select("date, status, work_minutes, check_in, check_out, shift_id, staff_reason, excused_at")
    .eq("workspace_id", ctx.workspaceId).eq("employee_id", ctx.employeeId).in("status", ["half_day", "absent"]).not("check_in", "is", null).is("excused_at", null)
    .gte("date", nextDay(today, -LOOK_BACK_DAYS)).lte("date", today).order("date", { ascending: false });
  const dates = (rows ?? []).map((r) => String(r.date).slice(0, 10));
  if (!dates.length) return NextResponse.json({ days: [] });
  const { data: asked } = await admin.from("hr_attendance_corrections").select("date, status, review_note, created_at")
    .eq("employee_id", ctx.employeeId).eq("field", "status").in("date", dates).order("created_at", { ascending: false });
  const days = [];
  for (const r of rows ?? []) {
    const date = String(r.date).slice(0, 10);
    if (await isMonthClosed(admin, ctx.workspaceId, date)) continue;
    const request = (asked ?? []).find((a) => String(a.date).slice(0, 10) === date) ?? null;
    // A reason already sent as a message counts as answered too.
    const answered = request ? { status: request.status, note: request.review_note ?? null } : r.staff_reason ? { status: "sent", note: null } : null;
    const leave = r.status === "half_day" && r.check_in ? await leaveTime(admin, ctx.workspaceId, ctx.employeeId, date, r.check_in, r.shift_id).catch(() => null) : null;
    days.push({ date, status: r.status, check_out: r.check_out ?? null, leave_at: leave?.halfDay ? leave.at.toISOString() : null, work_minutes: r.work_minutes ?? null, request: answered });
  }
  return NextResponse.json({ days });
}
