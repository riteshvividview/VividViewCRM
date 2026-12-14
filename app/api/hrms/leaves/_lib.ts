import type { SupabaseClient } from "@supabase/supabase-js";
import { dayOfWeek, getActiveShift } from "../attendance/_lib/helpers";
import { notifyUsers } from "../attendance/_lib/notifications";

export const PENDING_STATUSES = ["pending", "pending_l1", "pending_l2"];

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/**
 * Leave days a request actually consumes. Days off come from the employee's own shift
 * (Saturday and Sunday when there is none), holidays from the holiday calendar.
 *  - weekends_counted / holidays_counted: those days count as leave
 *  - sandwich_rule: days off BETWEEN two leave days count as leave too
 * Half days count as 0.5.
 */
export async function countLeaveDays(
  admin: SupabaseClient,
  workspaceId: string,
  leaveType: { weekends_counted?: boolean | null; holidays_counted?: boolean | null; sandwich_rule?: boolean | null },
  from: string,
  to: string,
  isHalfDay: boolean,
  employeeId: string,
): Promise<{ days: number; dates: string[] }> {
  const all = datesBetween(from, to);
  const [shift, { data: emp }, { data: hols }] = await Promise.all([
    getActiveShift(admin, workspaceId, employeeId, from),
    admin.from("hr_employees").select("department_id").eq("id", employeeId).maybeSingle(),
    admin.from("hr_holidays").select("date, department_ids").eq("workspace_id", workspaceId).gte("date", from).lte("date", to),
  ]);
  const workingDays = shift?.working_days?.length ? shift.working_days : [1, 2, 3, 4, 5];
  const holidays = new Set((hols ?? [])
    .filter((h) => !h.department_ids?.length || (!!emp?.department_id && h.department_ids.includes(emp.department_id)))
    .map((h) => String(h.date).slice(0, 10)));
  const counts = (d: string) => (leaveType.weekends_counted || workingDays.includes(dayOfWeek(d))) && (leaveType.holidays_counted || !holidays.has(d));

  let dates = all.filter(counts);
  if (leaveType.sandwich_rule && dates.length > 1) {
    const first = dates[0], last = dates[dates.length - 1];
    dates = all.filter((d) => d >= first && d <= last);
  }
  if (isHalfDay) return { days: dates.length ? 0.5 : 0, dates: dates.slice(0, 1) };
  return { days: dates.length, dates };
}

type LeaveTypeRow = {
  id: string; name: string; code: string; days_per_year: number | null; carry_forward_limit: number | null; is_paid: boolean;
  applicable_gender: string | null; accrual_type: string | null; allow_negative_balance: boolean | null;
};

/** Whether a leave type is meant for this employee (gendered types need the gender on their profile). */
export function genderFits(applicable: string | null | undefined, gender: string | null | undefined): boolean {
  if (!applicable || applicable === "all") return true;
  return applicable.replace("_only", "") === (gender ?? "").toLowerCase();
}

/** Comp-off is earned by working extra, never given as a yearly quota. */
export const COMP_OFF_CODE = "CO";

/**
 * Makes sure everyone has their leave for the year: the quota from their leave policy, or
 * from the leave type when they have no policy. What was left last year is carried over up
 * to the limit. Existing quotas and used days are never changed.
 */
export async function ensureYearBalances(admin: SupabaseClient, workspaceId: string, year: number, employeeIds?: string[]) {
  let empQuery = admin.from("hr_employees").select("id, gender, date_of_joining").eq("workspace_id", workspaceId).in("status", ["active", "on_notice"]);
  if (employeeIds) empQuery = empQuery.in("id", employeeIds);
  const [{ data: types }, { data: emps }] = await Promise.all([
    admin.from("hr_leave_types").select("id, name, code, days_per_year, carry_forward_limit, is_paid, applicable_gender, accrual_type, allow_negative_balance").eq("workspace_id", workspaceId),
    empQuery,
  ]);
  if (!types?.length || !emps?.length) return;
  const ids = emps.map((e) => e.id as string);
  const [{ data: rows }, { data: assigned }] = await Promise.all([
    admin.from("hr_leave_balances").select("id, employee_id, leave_type_id, year, total_days, used_days, pending_days, carried_forward_days").in("employee_id", ids).in("year", [year - 1, year]),
    admin.from("hr_employee_leave_policy").select("employee_id, policy_id").eq("is_active", true).in("employee_id", ids),
  ]);
  const policyIds = [...new Set((assigned ?? []).map((a) => a.policy_id as string))];
  const { data: rules } = policyIds.length
    ? await admin.from("hr_leave_policy_rules").select("policy_id, leave_type_id, annual_quota, carry_forward_limit").in("policy_id", policyIds)
    : { data: [] };

  const key = (e: string, t: string, y: number) => `${e}|${t}|${y}`;
  const byKey = new Map((rows ?? []).map((r) => [key(r.employee_id, r.leave_type_id, r.year), r]));
  const policyOf = new Map((assigned ?? []).map((a) => [a.employee_id as string, a.policy_id as string]));
  const now = new Date().toISOString();
  const missing: Record<string, unknown>[] = [];
  const recarry: { id: string; carried: number }[] = [];

  for (const e of emps) for (const t of types as LeaveTypeRow[]) {
    const policy = policyOf.get(e.id);
    const rule = policy ? (rules ?? []).find((r) => r.policy_id === policy && r.leave_type_id === t.id) : null;
    const quota = t.code === COMP_OFF_CODE ? 0 : policy ? Number(rule?.annual_quota ?? 0) : Number(t.days_per_year ?? 0);
    const prev = byKey.get(key(e.id, t.id, year - 1));
    const limit = Number((policy ? rule?.carry_forward_limit : t.carry_forward_limit) ?? 0);
    const left = prev ? Number(prev.total_days ?? 0) + Number(prev.carried_forward_days ?? 0) - Number(prev.used_days ?? 0) - Number(prev.pending_days ?? 0) : 0;
    const carried = prev ? Math.max(0, Math.min(limit, left)) : 0;
    const row = byKey.get(key(e.id, t.id, year));
    if (row) {
      // Last year can still change (a late cancellation), so what is carried over follows it.
      if (prev && Number(row.carried_forward_days ?? 0) !== carried) recarry.push({ id: row.id, carried });
    } else if ((quota > 0 || carried > 0) && genderFits(t.applicable_gender, e.gender)) {
      missing.push({ workspace_id: workspaceId, employee_id: e.id, leave_type_id: t.id, year, total_days: quota, used_days: 0, pending_days: 0, carried_forward_days: carried });
    }
  }
  if (missing.length) await admin.from("hr_leave_balances").upsert(missing, { onConflict: "employee_id,leave_type_id,year", ignoreDuplicates: true });
  await Promise.all(recarry.map((r) => admin.from("hr_leave_balances").update({ carried_forward_days: r.carried, updated_at: now }).eq("id", r.id)));
}

/** Part of the yearly quota already earned on a date. Only "monthly accrual" types build up over the year. */
export function earnedDays(total: number, accrualType: string | null | undefined, onDate: string, joined?: string | null): number {
  if (accrualType !== "monthly_accrual") return total;
  const year = onDate.slice(0, 4);
  if (joined && joined.slice(0, 7) > onDate.slice(0, 7)) return 0;
  const start = joined?.slice(0, 4) === year ? Number(joined.slice(5, 7)) : 1;
  const months = Number(onDate.slice(5, 7)) - start + 1;
  return Math.round(((total * months) / 12) * 2) / 2; // to the nearest half day
}

export interface BalanceRow {
  employee_id: string; leave_type_id: string; name: string; code: string; is_paid: boolean;
  total: number; carried: number; earned: number; used: number; pending: number; available: number; allow_negative: boolean; monthly: boolean;
}

/** Balances as people should see them: what can be taken on `onDate`. */
export async function readBalances(admin: SupabaseClient, workspaceId: string, onDate: string, employeeIds?: string[]): Promise<BalanceRow[]> {
  let q = admin.from("hr_leave_balances")
    .select("employee_id, leave_type_id, total_days, used_days, pending_days, carried_forward_days, hr_leave_types(name, code, is_paid, accrual_type, allow_negative_balance), hr_employees(date_of_joining)")
    .eq("workspace_id", workspaceId).eq("year", Number(onDate.slice(0, 4)));
  if (employeeIds) q = q.in("employee_id", employeeIds);
  const { data } = await q;
  const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
  return (data ?? []).map((b) => {
    const t = one<LeaveTypeRow>(b.hr_leave_types);
    const total = Number(b.total_days ?? 0), carried = Number(b.carried_forward_days ?? 0), used = Number(b.used_days ?? 0), pending = Number(b.pending_days ?? 0);
    const earned = earnedDays(total, t?.accrual_type, onDate, one<{ date_of_joining: string | null }>(b.hr_employees)?.date_of_joining);
    return {
      employee_id: b.employee_id, leave_type_id: b.leave_type_id, name: t?.name ?? "Leave", code: t?.code ?? "", is_paid: t?.is_paid ?? true,
      total, carried, earned, used, pending, available: earned + carried - used - pending,
      allow_negative: !!t?.allow_negative_balance, monthly: t?.accrual_type === "monthly_accrual",
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** Adds the given deltas to an employee's balance row for the leave's year (no-op if none allocated). */
export async function adjustBalance(
  admin: SupabaseClient,
  employeeId: string,
  leaveTypeId: string,
  year: number,
  delta: { pending?: number; used?: number },
) {
  const { data: bal } = await admin.from("hr_leave_balances").select("id, pending_days, used_days")
    .eq("employee_id", employeeId).eq("leave_type_id", leaveTypeId).eq("year", year).maybeSingle();
  if (!bal) return;
  await admin.from("hr_leave_balances").update({
    pending_days: Math.max(0, Number(bal.pending_days ?? 0) + (delta.pending ?? 0)),
    used_days: Math.max(0, Number(bal.used_days ?? 0) + (delta.used ?? 0)),
    updated_at: new Date().toISOString(),
  }).eq("id", bal.id);
}

/** Marks approved leave days in attendance so dashboards and payroll LOP see them. */
export async function markAttendanceOnLeave(admin: SupabaseClient, workspaceId: string, employeeId: string, dates: string[]) {
  if (!dates.length) return;
  await admin.from("hr_attendance").upsert(
    dates.map((date) => ({ workspace_id: workspaceId, employee_id: employeeId, date, status: "on_leave" })),
    { onConflict: "employee_id,date", ignoreDuplicates: false },
  );
}

export async function clearAttendanceOnLeave(admin: SupabaseClient, employeeId: string, from: string, to: string) {
  await admin.from("hr_attendance").delete()
    .eq("employee_id", employeeId).eq("status", "on_leave").gte("date", from).lte("date", to);
}

/** "Notify team members": tells the person's department (or the people under the same manager) that they will be away. */
export async function notifyTeamOfLeave(admin: SupabaseClient, workspaceId: string, employeeId: string, name: string, when: string, leaveId: string, except: string[]) {
  const { data: me } = await admin.from("hr_employees").select("user_id, department_id, reporting_manager_id").eq("id", employeeId).maybeSingle();
  if (!me || (!me.department_id && !me.reporting_manager_id)) return;
  const q = admin.from("hr_employees").select("user_id").eq("workspace_id", workspaceId).in("status", ["active", "on_notice"]).neq("id", employeeId);
  const { data } = await (me.department_id ? q.eq("department_id", me.department_id) : q.eq("reporting_manager_id", me.reporting_manager_id));
  await notifyUsers(admin, workspaceId, (data ?? []).map((e) => e.user_id as string | null), {
    type: "leave_decision", title: `${name} will be on leave`, body: when, entity_type: "leave_application", entity_id: leaveId,
  }, except);
}
