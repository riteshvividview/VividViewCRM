import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { createServerClient } from "@supabase/ssr";
import { createClient as createAdminClient, SupabaseClient } from "@supabase/supabase-js";
import { profileOf, signedIn } from "@/lib/auth/fast";
import { cookies } from "next/headers";
import { isComingSoonApp } from "@/lib/rbac/modules";
import type { UserRole } from "@/types";
import { DEFAULT_CYCLE, cycleOf, type CycleRules } from "@/lib/hrms/cycle";

export function adminClient(): SupabaseClient {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

export interface AuthContext {
  userId: string;
  workspaceId: string;
  role: string;
  employeeId: string | null;
  departmentId: string | null;
  /** A CEO: super admin or no set timings. No attendance, leave balance or approver above them. */
  isHead: boolean;
}

/** Resolves the calling user's workspace, role, and linked hr_employees record. */
export async function getAuthContext(): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {}
        },
      },
    }
  );

  const claims = await signedIn(supabase);
  if (!claims) return null;
  const user = { id: claims.sub };

  const admin = adminClient();
  const profile = await profileOf(admin, user.id);
  if (!profile?.workspace_id || profile.disabled) return null;
  // HRMS isn't open to this role yet: its APIs stay shut too.
  if (isComingSoonApp("hrms", (profile.role ?? "employee") as UserRole, user.id)) return null;

  const { data: employee } = await admin
    .from("hr_employees")
    .select("id, department_id, time_type")
    .eq("user_id", user.id)
    .eq("workspace_id", profile.workspace_id)
    .maybeSingle();

  return {
    userId: user.id,
    workspaceId: profile.workspace_id,
    role: profile.role ?? "employee",
    employeeId: employee?.id ?? null,
    departmentId: employee?.department_id ?? null,
    isHead: profile.role === "super_admin" || employee?.time_type === "no_timings",
  };
}

export function isHR(role: string): boolean {
  return role === "super_admin" || role === "hr";
}

/** The workspace's monthly cycle and new-joiner rule. Calendar months until a super admin sets one. */
export async function getCycleRules(admin: SupabaseClient, workspaceId: string): Promise<CycleRules> {
  const { data, error } = await admin.from("hr_payroll_settings").select("*").eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw new Error(error.message);
  return {
    startDay: Number(data?.cycle_start_day ?? DEFAULT_CYCLE.startDay),
    joinerDays: Number(data?.joiner_cutoff_days ?? DEFAULT_CYCLE.joinerDays),
    joinerDay: Number(data?.joiner_cutoff_day ?? 0),
  };
}

// ── Audit log (shared, generic/polymorphic — see hr_audit_logs) ────────────────

export async function writeAuditLog(
  admin: SupabaseClient,
  workspaceId: string,
  params: {
    entity_type: string;
    entity_id?: string | null;
    action: string;
    description?: string | null;
    changes?: Record<string, unknown> | null;
    performed_by?: string | null;
  }
) {
  await admin.from("hr_audit_logs").insert({
    workspace_id: workspaceId,
    entity_type: params.entity_type,
    entity_id: params.entity_id ?? null,
    action: params.action,
    description: params.description ?? null,
    changes: params.changes ?? null,
    performed_by: params.performed_by ?? null,
  });
}

// ── Date / time helpers (Asia/Kolkata) ─────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateString(s: string): boolean {
  return DATE_RE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
}

export function istToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function istMinutesNow(): number {
  return tsToISTMinutes(new Date().toISOString());
}

/** Minutes-of-day (IST) for an arbitrary ISO timestamp. */
export function tsToISTMinutes(ts: string): number {
  const parts = new Date(ts).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const [h, m] = parts.split(":").map(Number);
  return h * 60 + m;
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** Formats an ISO timestamp as "HH:MM" in IST (24-hour). */
export function isoToISTTime(ts: string): string {
  return new Date(ts).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

/** Combines a date (YYYY-MM-DD) and an IST "HH:MM" time into a UTC ISO timestamp. */
export function istDateTimeToISO(dateStr: string, time: string): string {
  const [h, m] = time.split(":").map(Number);
  const [y, mo, d] = dateStr.split("-").map(Number);
  let utcMinutes = h * 60 + m - 330; // IST = UTC+5:30
  let dayOffset = 0;
  if (utcMinutes < 0) { utcMinutes += 1440; dayOffset = -1; }
  else if (utcMinutes >= 1440) { utcMinutes -= 1440; dayOffset = 1; }
  return new Date(Date.UTC(y, mo - 1, d + dayOffset, Math.floor(utcMinutes / 60), utcMinutes % 60, 0)).toISOString();
}

/** 0 = Sunday ... 6 = Saturday, matching JS Date.getDay() */
export function dayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// ── Shift lookups ───────────────────────────────────────────────────────────────

export interface Shift {
  id: string;
  workspace_id: string;
  name: string;
  code: string;
  start_time: string;
  end_time: string;
  is_night_shift: boolean;
  is_flexible: boolean;
  flexible_hours_per_day: number | null;
  working_days: number[];
  /** Saturdays of the month that are off even though Saturday is a working day, e.g. [2, 4]. */
  saturdays_off?: number[] | null;
  break_minutes: number;
  grace_period_minutes: number;
  half_day_threshold_minutes: number;
  full_day_threshold_minutes: number;
  overtime_threshold_minutes: number;
  is_default: boolean;
  status: string;
}

export async function getDefaultShift(admin: SupabaseClient, workspaceId: string): Promise<Shift | null> {
  const { data, error } = await admin
    .from("hr_shifts")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("is_default", true)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Shift) ?? null;
}

/** All active shifts in the workspace, used for auto shift detection. */
export async function getActiveShifts(admin: SupabaseClient, workspaceId: string): Promise<Shift[]> {
  const { data } = await admin
    .from("hr_shifts")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("status", "active");
  return (data as Shift[]) ?? [];
}

export async function getShiftById(admin: SupabaseClient, shiftId: string): Promise<Shift | null> {
  const { data, error } = await admin.from("hr_shifts").select("*").eq("id", shiftId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Shift) ?? null;
}

/** Returns the shift from an explicit, effective-dated assignment, if any (no default fallback). */
export async function getAssignedShift(
  admin: SupabaseClient,
  workspaceId: string,
  employeeId: string,
  dateStr: string
): Promise<Shift | null> {
  const { data } = await admin
    .from("hr_shift_assignments")
    .select("shift_id, effective_from, effective_to, hr_shifts(*)")
    .eq("workspace_id", workspaceId)
    .eq("employee_id", employeeId)
    .lte("effective_from", dateStr)
    .or(`effective_to.is.null,effective_to.gte.${dateStr}`)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shift = (data as any)?.hr_shifts;
  return (shift as Shift) ?? null;
}

/** Returns the shift effective for the employee on the given date, falling back to the workspace default shift. */
export async function getActiveShift(
  admin: SupabaseClient,
  workspaceId: string,
  employeeId: string,
  dateStr: string
): Promise<Shift | null> {
  const assigned = await getAssignedShift(admin, workspaceId, employeeId, dateStr);
  if (assigned) return assigned;
  return getDefaultShift(admin, workspaceId);
}

/** Picks the active shift whose start time is closest (on a 24h clock) to the given minute-of-day. */
export function pickShiftByTime(shifts: Shift[], minutes: number): Shift {
  let best = shifts[0];
  let bestDist = Infinity;
  for (const shift of shifts) {
    const start = timeToMinutes(shift.start_time);
    const diff = Math.abs(minutes - start);
    const dist = Math.min(diff, 1440 - diff);
    if (dist < bestDist) {
      bestDist = dist;
      best = shift;
    }
  }
  return best;
}

/**
 * Resolves the shift to use for a punch: an explicit shift assignment always wins
 * (Employee Shift Assignment). With no assignment, auto-detects the workspace shift
 * whose start time is closest to the punch time (Auto Shift Detection) instead of
 * always falling back to the single default shift.
 */
export async function resolveShiftForCheckIn(
  admin: SupabaseClient,
  workspaceId: string,
  employeeId: string,
  dateStr: string,
  checkInMinutes: number
): Promise<Shift | null> {
  const assigned = await getAssignedShift(admin, workspaceId, employeeId, dateStr);
  if (assigned) return assigned;

  const shifts = await getActiveShifts(admin, workspaceId);
  if (shifts.length === 0) return null;
  if (shifts.length === 1) return shifts[0];
  return pickShiftByTime(shifts, checkInMinutes);
}

// ── Holiday / leave lookups ────────────────────────────────────────────────────

export async function isHoliday(
  admin: SupabaseClient,
  workspaceId: string,
  dateStr: string,
  departmentId: string | null
): Promise<boolean> {
  const { data } = await admin
    .from("hr_holidays")
    .select("department_ids")
    .eq("workspace_id", workspaceId)
    .neq("holiday_type", "optional") // floater holidays are only off for those who take the leave
    .eq("date", dateStr);

  if (!data || data.length === 0) return false;
  return data.some((h) => {
    const deptIds = h.department_ids as string[] | null;
    return !deptIds || deptIds.length === 0 || (!!departmentId && deptIds.includes(departmentId));
  });
}

/** True if the monthly cycle containing dateStr (YYYY-MM-DD) has been closed via monthly attendance processing. */
export async function isMonthClosed(
  admin: SupabaseClient,
  workspaceId: string,
  dateStr: string
): Promise<boolean> {
  const { year, month } = cycleOf(dateStr, (await getCycleRules(admin, workspaceId)).startDay);
  const { data, error } = await admin
    .from("hr_attendance_monthly_closures")
    .select("status")
    .eq("workspace_id", workspaceId)
    .eq("year", year)
    .eq("month", month)
    .maybeSingle();
  if(error)throw new Error("Cannot verify attendance closure");
  return data?.status === "closed";
}

export async function isOnApprovedLeave(
  admin: SupabaseClient,
  workspaceId: string,
  employeeId: string,
  dateStr: string
): Promise<boolean> {
  const { data } = await admin
    .from("hr_leave_applications")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("employee_id", employeeId)
    .eq("status", "approved")
    .or(REAL_LEAVE)
    .lte("from_date", dateStr)
    .gte("to_date", dateStr)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

// ── Status computation ────────────────────────────────────────────────────────

/** Default status for a day with no punch yet. */
export const NO_SHIFT = "Add a shift first (HRMS > Attendance > Manage Shifts). It sets the working hours and days off.";

/** A weekly day off. Without a shift it is Saturday and Sunday, the same as leave counts them. */
export function isDayOff(shift: Pick<Shift, "working_days" | "saturdays_off"> | null | undefined, dateStr: string): boolean {
  const day = dayOfWeek(dateStr);
  if (!(shift?.working_days?.length ? shift.working_days : [1, 2, 3, 4, 5]).includes(day)) return true;
  return day === 6 && !!shift?.saturdays_off?.includes(saturdayOfMonth(dateStr));
}

/** 1 for the first Saturday of the month, 2 for the second, and so on. */
export function saturdayOfMonth(dateStr: string): number {
  return Math.ceil(Number(dateStr.slice(8, 10)) / 7);
}

export function noPunchStatus(opts: {
  isHoliday: boolean;
  isWeekend: boolean;
  isOnLeave: boolean;
}): "holiday" | "weekend" | "on_leave" | "absent" {
  if (opts.isHoliday) return "holiday";
  if (opts.isWeekend) return "weekend";
  if (opts.isOnLeave) return "on_leave";
  return "absent";
}

/**
 * From this day there is no "late": coming in after the grace period (10:15 for the 9:45 shift) makes the day a half day.
 * Earlier days keep the old rule, so past pay doesn't change.
 */
export const LATE_IS_HALF_DAY_FROM = "2027-01-01";
export const lateIsHalfDay = (date?: string) => !!date && date >= LATE_IS_HALF_DAY_FROM;

/**
 * From LATE_IS_HALF_DAY_FROM nobody leaves before the shift ends (6:45 pm), however early they came in.
 * Coming in within the grace time adds those minutes after the shift end: leave at check-in + full day.
 * So the must-stay time is the later of the shift end and check-in + full day (minutes from midnight, IST).
 */
export function mustStayTill(shift: Pick<Shift, "end_time" | "full_day_threshold_minutes">, checkInMinutes: number): number {
  return Math.max(timeToMinutes(shift.end_time), checkInMinutes + Number(shift.full_day_threshold_minutes ?? 540));
}

export function computeCheckIn(shift: Shift, checkInMinutes: number, date?: string): { late_minutes: number; status: "present" | "late" | "half_day" } {
  if (shift.is_flexible) return { late_minutes: 0, status: "present" };
  const shiftStart = timeToMinutes(shift.start_time);
  const lateMinutes = Math.max(0, checkInMinutes - (shiftStart + shift.grace_period_minutes));
  return { late_minutes: lateMinutes, status: lateMinutes > 0 ? (lateIsHalfDay(date) ? "half_day" : "late") : "present" };
}

export function computeCheckOut(
  shift: Shift,
  workMinutes: number,
  checkOutMinutes: number,
  workMode: string,
  lateMinutes: number,
  /** Check-in to check-out, breaks included. The half-day rule uses this: time in office is what counts. */
  officeMinutes: number = workMinutes,
  /** The day (YYYY-MM-DD). From LATE_IS_HALF_DAY_FROM, coming in late makes it a half day. */
  date?: string,
): { status: string; overtime_minutes: number; early_leave_minutes: number } {
  const overtimeMinutes = Math.max(0, workMinutes - shift.overtime_threshold_minutes);

  let earlyLeaveMinutes = 0;
  if (!shift.is_flexible) {
    let shiftEnd = timeToMinutes(shift.end_time);
    let effectiveCheckOut = checkOutMinutes;
    if (shift.is_night_shift) {
      shiftEnd += 1440;
      if (effectiveCheckOut < timeToMinutes(shift.start_time)) effectiveCheckOut += 1440;
    }
    earlyLeaveMinutes = Math.max(0, shiftEnd - effectiveCheckOut);
  }

  let status: string;
  if (officeMinutes < shift.half_day_threshold_minutes) status = "absent"; // too short to count even as half a day
  else if (lateMinutes > 0 && lateIsHalfDay(date)) status = "half_day"; // came in after the grace period: half day, whenever they leave
  else if (officeMinutes < shift.full_day_threshold_minutes) status = "half_day";
  // Left before the must-stay time (6:45 pm, or check-in + 9h when they came in after 9:45): half day.
  else if (lateIsHalfDay(date) && !shift.is_flexible && !shift.is_night_shift && checkOutMinutes < mustStayTill(shift, checkOutMinutes - officeMinutes)) status = "half_day";
  else if (workMode === "work_from_home") status = "work_from_home";
  else if (lateMinutes > 0) status = "late";
  else status = "present";

  return { status, overtime_minutes: overtimeMinutes, early_leave_minutes: earlyLeaveMinutes };
}
