import { pingHrms } from "@/app/api/hrms/attendance/_lib/live";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NOT_FREELANCER } from "@/lib/hrms/people";
import { getActiveShift, getCycleRules, isDayOff } from "../attendance/_lib/helpers";
import { cycleOf, daysIn, firstLeaveCycle, nextDay, type Cycle, type CycleRules } from "@/lib/hrms/cycle";
import { dayRange, notifyUsers } from "../attendance/_lib/notifications";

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
    admin.from("hr_holidays").select("date, department_ids").neq("holiday_type", "optional").eq("workspace_id", workspaceId).gte("date", from).lte("date", to),
  ]);
  const holidays = new Set((hols ?? [])
    .filter((h) => !h.department_ids?.length || (!!emp?.department_id && h.department_ids.includes(emp.department_id)))
    .map((h) => String(h.date).slice(0, 10)));
  const counts = (d: string) => (leaveType.weekends_counted || !isDayOff(shift, d)) && (leaveType.holidays_counted || !holidays.has(d));

  let dates = all.filter(counts);
  if (leaveType.sandwich_rule && dates.length > 1) {
    const first = dates[0], last = dates[dates.length - 1];
    dates = all.filter((d) => d >= first && d <= last);
  }
  if (isHalfDay) return { days: dates.length ? 0.5 : 0, dates: dates.slice(0, 1) };
  return { days: dates.length, dates };
}

/**
 * accrual_type:
 *  - annual_upfront:  the whole quota on 1 January, unused days expire on 31 December
 *  - monthly_accrual: quota / 12 more every cycle, unused days add up over the year
 *  - quarterly_accrual: a quarter of the quota at the start of every 3 cycles (3 days every 3 months), unused days add up
 *  - per_cycle:       quota / 12 every cycle, unused days expire with the cycle
 */
type LeaveTypeRow = {
  id: string; name: string; code: string; days_per_year: number | null; carry_forward_limit: number | null; is_paid: boolean;
  applicable_gender: string | null; accrual_type: string | null; allow_negative_balance: boolean | null; is_active?: boolean | null;
  allowed_in_probation?: boolean | null;
};

/**
 * Leave like Paid or Casual is not given during probation (only Sick, and Menstrual for women).
 * For those types the leave counts from the day after probation ends, with the same joining cutoff.
 */
export function leaveStart(type: { allowed_in_probation?: boolean | null }, e: { date_of_joining?: string | null; probation_end_date?: string | null; in_probation?: boolean | null }): string | null {
  const joined = e.date_of_joining ?? null;
  // Still in probation (not confirmed yet, as in Keka) even if the end date has passed: none of this leave yet.
  if (type.allowed_in_probation === false && e.in_probation) return "2999-01-01";
  if (type.allowed_in_probation !== false || !e.probation_end_date) return joined;
  const after = nextDay(String(e.probation_end_date).slice(0, 10));
  return !joined || after > joined ? after : joined;
}

/** Whether a leave type is meant for this employee (gendered types need the gender on their profile). */
export function genderFits(applicable: string | null | undefined, gender: string | null | undefined): boolean {
  if (!applicable || applicable === "all") return true;
  return applicable.replace("_only", "") === (gender ?? "").toLowerCase();
}

/**
 * Floaters in the year someone joins go by the joining quarter (HR rules): 3 for January to March,
 * 2 for April to June, 1 for July to September, none for October to December. The full 3 from next year.
 */
export function floaterQuota(typeName: string, quota: number, joined: string | null | undefined, year: number): number {
  if (!/float/i.test(typeName) || !joined || Number(joined.slice(0, 4)) !== year) return quota;
  const quarter = Math.floor((Number(joined.slice(5, 7)) - 1) / 3);
  return Math.max(0, quota - quarter);
}

/** Comp-off is earned by working extra, never given as a yearly quota. */
export const COMP_OFF_CODE = "CO";

const half = (n: number) => Math.round(n * 2) / 2;
const one = <T,>(v: unknown) => (Array.isArray(v) ? v[0] : v) as T | null;
const byCycle = (accrual: string | null | undefined) => accrual === "per_cycle" || accrual === "monthly_accrual" || accrual === "quarterly_accrual";
/** Types that build up over the year (and can be used up to the last cycle of it). */
export const accrues = (accrual: string | null | undefined) => accrual === "monthly_accrual" || accrual === "quarterly_accrual";

/** The balance year a date counts towards. Leave that builds up by cycle follows the cycle: 26 December is already next year's. */
export const leaveYear = (accrual: string | null | undefined, date: string, rules: CycleRules) =>
  byCycle(accrual) ? cycleOf(date, rules.startDay).year : Number(date.slice(0, 4));

/** Part of the yearly quota already earned on a date. Only accruing types build up over the year. */
export function earnedDays(total: number, accrualType: string | null | undefined, onDate: string, joined: string | null | undefined, rules: CycleRules): number {
  if (!accrues(accrualType)) return total;
  const now = cycleOf(onDate, rules.startDay);
  const first = joined ? firstLeaveCycle(joined, rules) : null;
  if (first && first.from > now.from) return 0;
  const start = first?.year === now.year ? first.month : 1;
  // Quarterly: the whole quarter is given at its start (cycles 1-3, 4-6, 7-9, 10-12).
  const upTo = accrualType === "quarterly_accrual" ? Math.ceil(now.month / 3) * 3 : now.month;
  return half((total * (upTo - start + 1)) / 12);
}

/**
 * Makes sure everyone has their leave for the year `onDate` falls in: the quota from their
 * leave policy, or from the leave type when they have no policy. What was left last year is
 * carried over up to the limit. Existing quotas and used days are never changed.
 * Per-cycle leave needs no row: it is worked out from the requests (see readBalances).
 */
export async function ensureYearBalances(admin: SupabaseClient, workspaceId: string, onDate: string, employeeIds?: string[]) {
  let empQuery = admin.from("hr_employees").select("id, gender, date_of_joining, probation_end_date, in_probation").eq("workspace_id", workspaceId).or(NOT_FREELANCER).in("status", ["active", "on_notice"]);
  if (employeeIds) empQuery = empQuery.in("id", employeeIds);
  const [{ data: allTypes }, { data: emps }, rules] = await Promise.all([
    admin.from("hr_leave_types").select("*").eq("workspace_id", workspaceId),
    empQuery,
    getCycleRules(admin, workspaceId),
  ]);
  const types = ((allTypes ?? []) as LeaveTypeRow[]).filter((t) => t.is_active !== false && t.accrual_type !== "per_cycle");
  if (!types.length || !emps?.length) return;
  const ids = emps.map((e) => e.id as string);
  const y = Number(onDate.slice(0, 4));
  const [{ data: rows }, { policyOf, ruleOf }] = await Promise.all([
    admin.from("hr_leave_balances").select("*").in("employee_id", ids).in("year", [y - 1, y, y + 1]),
    loadPolicies(admin, ids),
  ]);

  const key = (e: string, t: string, yr: number) => `${e}|${t}|${yr}`;
  const byKey = new Map((rows ?? []).map((r) => [key(r.employee_id, r.leave_type_id, r.year), r]));
  const now = new Date().toISOString();
  const missing: Record<string, unknown>[] = [];
  const recarry: { id: string; carried: number }[] = [];

  for (const e of emps) for (const t of types) {
    const year = leaveYear(t.accrual_type, onDate, rules);
    const policy = policyOf.get(e.id);
    const rule = ruleOf(e.id, t.id);
    const full = t.code === COMP_OFF_CODE ? 0 : policy ? Number(rule?.annual_quota ?? 0) : Number(t.days_per_year ?? 0);
    const quota = floaterQuota(t.name, full, e.date_of_joining, year);
    const prev = byKey.get(key(e.id, t.id, year - 1));
    const limit = Number((policy ? rule?.carry_forward_limit : t.carry_forward_limit) ?? 0);
    const left = prev ? leftAtYearEnd(prev, t.accrual_type, leaveStart(t, e), rules) - Number(prev.pending_days ?? 0) : 0;
    const carried = prev ? Math.max(0, Math.min(limit, left)) : 0;
    const row = byKey.get(key(e.id, t.id, year));
    if (row) {
      // Last year can still change (a late cancellation), so what is carried over follows it.
      // With no carry-over limit nothing is carried automatically, so a value there was set on
      // purpose (Keka import or balance sync) and is kept.
      if (prev && limit > 0 && Number(row.carried_forward_days ?? 0) !== carried) recarry.push({ id: row.id, carried });
    } else if ((quota > 0 || carried > 0) && genderFits(t.applicable_gender, e.gender)) {
      missing.push({ workspace_id: workspaceId, employee_id: e.id, leave_type_id: t.id, year, total_days: quota, used_days: 0, pending_days: 0, carried_forward_days: carried });
    }
  }
  if (missing.length) await admin.from("hr_leave_balances").upsert(missing, { onConflict: "employee_id,leave_type_id,year", ignoreDuplicates: true });
  await Promise.all(recarry.map((r) => admin.from("hr_leave_balances").update({ carried_forward_days: r.carried, updated_at: now }).eq("id", r.id)));
}

type StoredBalance = { year: number; total_days?: unknown; carried_forward_days?: unknown; used_days?: unknown; paid_out_days?: unknown };

/** Days left when a balance year closed (or on the last working day, when that came first). */
export function leftAtYearEnd(b: StoredBalance, accrual: string | null | undefined, joined: string | null | undefined, rules: CycleRules, exit?: string | null): number {
  const lastDay = `${b.year}-12-01`; // inside the December cycle whatever the start day
  const earned = earnedDays(Number(b.total_days ?? 0), accrual, exit && exit < lastDay ? exit : lastDay, joined, rules);
  return earned + Number(b.carried_forward_days ?? 0) - Number(b.used_days ?? 0) - Number(b.paid_out_days ?? 0);
}

async function loadPolicies(admin: SupabaseClient, ids: string[]) {
  const { data: assigned } = await admin.from("hr_employee_leave_policy").select("employee_id, policy_id").eq("is_active", true).in("employee_id", ids);
  const policyOf = new Map((assigned ?? []).map((a) => [a.employee_id as string, a.policy_id as string]));
  const policyIds = [...new Set(policyOf.values())];
  const { data } = policyIds.length
    ? await admin.from("hr_leave_policy_rules").select("policy_id, leave_type_id, annual_quota, carry_forward_limit").in("policy_id", policyIds)
    : { data: [] };
  const ruleOf = (emp: string, type: string) => (data ?? []).find((r) => r.policy_id === policyOf.get(emp) && r.leave_type_id === type) ?? null;
  return { policyOf, ruleOf };
}

export interface LeaveApp {
  employee_id: string; leave_type_id: string; from_date: string; to_date: string; days_count: number; is_half_day: boolean | null;
  status: string; unpaid_days?: number | null; unpaid_dates?: string[] | null; long_leave?: boolean | null;
}

/** Days of a request taken from the balance (the rest is unpaid). */
export const paidDays = (a: { days_count: unknown; unpaid_days?: unknown }) => Number(a.days_count) - Number(a.unpaid_days ?? 0);

/** Days of a request taken from the balance inside one cycle. */
async function daysInCycle(admin: SupabaseClient, workspaceId: string, app: LeaveApp, type: Record<string, unknown>, c: Cycle): Promise<number> {
  if (app.from_date >= c.from && app.to_date <= c.to) return paidDays(app);
  const { dates } = await countLeaveDays(admin, workspaceId, type, app.from_date, app.to_date, !!app.is_half_day, app.employee_id);
  const unpaid = new Set(app.unpaid_dates ?? []);
  return dates.filter((d) => d >= c.from && d <= c.to && !unpaid.has(d)).length;
}

async function appsInCycle(admin: SupabaseClient, workspaceId: string, c: Cycle, typeIds: string[], employeeIds?: string[]): Promise<LeaveApp[]> {
  if (!typeIds.length) return [];
  let q = admin.from("hr_leave_applications").select("*").eq("workspace_id", workspaceId).in("leave_type_id", typeIds)
    .in("status", [...PENDING_STATUSES, "approved"]).lte("from_date", c.to).gte("to_date", c.from);
  if (employeeIds) q = q.in("employee_id", employeeIds);
  return ((await q).data ?? []) as LeaveApp[];
}

export interface BalanceRow {
  employee_id: string; leave_type_id: string; name: string; code: string; is_paid: boolean;
  total: number; carried: number; earned: number; used: number; pending: number; available: number; allow_negative: boolean; monthly: boolean;
  /** "cycle": renews every cycle. "year": belongs to the year. */
  period: "cycle" | "year";
  /** The last day these days can be used. */
  valid_until: string;
}

/** Balances as people should see them: what can be taken on `onDate`. */
export async function readBalances(admin: SupabaseClient, workspaceId: string, onDate: string, employeeIds?: string[]): Promise<BalanceRow[]> {
  const rules = await getCycleRules(admin, workspaceId);
  const cycle = cycleOf(onDate, rules.startDay);
  const calendarYear = Number(onDate.slice(0, 4));
  let eq = admin.from("hr_employees").select("id, gender, date_of_joining, probation_end_date, in_probation").eq("workspace_id", workspaceId).or(NOT_FREELANCER);
  eq = employeeIds ? eq.in("id", employeeIds) : eq.in("status", ["active", "on_notice"]);
  let bq = admin.from("hr_leave_balances").select("*").eq("workspace_id", workspaceId).in("year", [...new Set([calendarYear, cycle.year])]);
  if (employeeIds) bq = bq.in("employee_id", employeeIds);
  const [{ data: typeRows }, { data: emps }, { data: stored }] = await Promise.all([
    admin.from("hr_leave_types").select("*").eq("workspace_id", workspaceId), eq, bq,
  ]);
  const types = ((typeRows ?? []) as LeaveTypeRow[]).filter((t) => t.is_active !== false);
  const typeOf = new Map(types.map((t) => [t.id, t]));
  const empOf = new Map((emps ?? []).map((e) => [e.id as string, e]));
  const out: BalanceRow[] = [];

  for (const b of stored ?? []) {
    const t = typeOf.get(b.leave_type_id), e = empOf.get(b.employee_id);
    if (!t || !e || t.accrual_type === "per_cycle" || b.year !== leaveYear(t.accrual_type, onDate, rules)) continue;
    const total = Number(b.total_days ?? 0), carried = Number(b.carried_forward_days ?? 0);
    const used = Number(b.used_days ?? 0), pending = Number(b.pending_days ?? 0), paidOut = Number(b.paid_out_days ?? 0);
    // No quota at all (unpaid leave with history): there is no balance to show.
    if (total + carried === 0 && Number(t.days_per_year ?? 0) === 0 && t.code !== COMP_OFF_CODE) continue;
    const earned = earnedDays(total, t.accrual_type, onDate, leaveStart(t, e), rules);
    const monthly = accrues(t.accrual_type);
    out.push({
      employee_id: b.employee_id, leave_type_id: t.id, name: t.name, code: t.code, is_paid: t.is_paid,
      total, carried, earned, used, pending, available: Math.round((earned + carried - used - pending - paidOut) * 100) / 100,
      allow_negative: !!t.allow_negative_balance, monthly, period: "year",
      valid_until: monthly ? cycleOf(`${b.year}-12-01`, rules.startDay).to : `${b.year}-12-31`,
    });
  }

  const cycleTypes = types.filter((t) => t.accrual_type === "per_cycle");
  if (cycleTypes.length && empOf.size) {
    const [apps, { policyOf, ruleOf }] = await Promise.all([
      appsInCycle(admin, workspaceId, cycle, cycleTypes.map((t) => t.id), employeeIds),
      loadPolicies(admin, [...empOf.keys()]),
    ]);
    for (const e of empOf.values()) for (const t of cycleTypes) {
      const rule = ruleOf(e.id, t.id);
      if (!genderFits(t.applicable_gender, e.gender) || (policyOf.has(e.id) && !rule)) continue;
      const start = leaveStart(t, e);
      const eligible = !start || firstLeaveCycle(start, rules).from <= cycle.from;
      const total = half(Number(rule?.annual_quota ?? t.days_per_year ?? 0) / 12);
      const earned = eligible ? total : 0;
      let used = 0, pending = 0;
      for (const app of apps.filter((x) => x.employee_id === e.id && x.leave_type_id === t.id)) {
        const n = await daysInCycle(admin, workspaceId, app, t as unknown as Record<string, unknown>, cycle);
        if (app.status === "approved") used += n; else pending += n;
      }
      out.push({
        employee_id: e.id, leave_type_id: t.id, name: t.name, code: t.code, is_paid: t.is_paid,
        total, carried: 0, earned, used, pending, available: earned - used - pending,
        allow_negative: !!t.allow_negative_balance, monthly: false, period: "cycle", valid_until: cycle.to,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const n = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;

/**
 * Checks a request against the balance and splits it into paid and unpaid days.
 *  - per-cycle leave is checked for each cycle the dates touch
 *  - max_per_cycle caps the paid days in a cycle, except for the long leave (long_leave_days
 *    or more at once) allowed long_leaves_per_year times a year
 *  - with overflow_unpaid the days beyond that become unpaid, otherwise the request is refused
 */
export async function checkBalance(
  admin: SupabaseClient, workspaceId: string, type: Record<string, unknown> & LeaveTypeRow,
  employeeId: string, dates: string[], isHalfDay: boolean,
): Promise<{ error: string | null; available: number | null; unpaidDates: string[]; unpaidDays: number; longLeave: boolean; hasBalance: boolean }> {
  const rules = await getCycleRules(admin, workspaceId);
  const unit = isHalfDay ? 0.5 : 1;
  const overflow = !!type.overflow_unpaid;
  const balanceOn = async (d: string) => (await readBalances(admin, workspaceId, d, [employeeId])).find((b) => b.leave_type_id === type.id) ?? null;
  const first = await balanceOn(dates[0]);
  const result = { error: null as string | null, available: first?.available ?? null, unpaidDates: [] as string[], unpaidDays: 0, longLeave: false, hasBalance: !!first };
  if (type.allow_negative_balance || (!first && !overflow)) return result;

  const cycles = new Map<string, { c: Cycle; dates: string[] }>();
  for (const d of dates) {
    const c = cycleOf(d, rules.startDay);
    const at = cycles.get(c.from) ?? { c, dates: [] };
    at.dates.push(d);
    cycles.set(c.from, at);
  }

  const cap = Number(type.max_per_cycle ?? 0), longFrom = Number(type.long_leave_days ?? 0);
  if (longFrom > 0 && dates.length >= longFrom) {
    const year = leaveYear(type.accrual_type, dates[0], rules);
    const { data: before } = await admin.from("hr_leave_applications").select("from_date").eq("employee_id", employeeId).eq("leave_type_id", type.id)
      .eq("long_leave", true).in("status", [...PENDING_STATUSES, "approved"]);
    result.longLeave = (before ?? []).filter((l) => leaveYear(type.accrual_type, l.from_date, rules) === year).length < Number(type.long_leaves_per_year ?? 0);
  }

  let left = first?.available ?? 0; // yearly balance, shared by all cycles the request touches
  for (const { c, dates: inCycle } of cycles.values()) {
    if (type.accrual_type === "per_cycle") left = (c.from === cycleOf(dates[0], rules.startDay).from ? first : await balanceOn(inCycle[0]))?.available ?? 0;
    let room = Infinity;
    if (cap > 0 && !result.longLeave) {
      const apps = await appsInCycle(admin, workspaceId, c, [type.id], [employeeId]);
      let taken = 0;
      for (const a of apps) taken += await daysInCycle(admin, workspaceId, a, type, c);
      room = cap - taken;
    }
    const want = inCycle.length * unit;
    if (!overflow && want > Math.min(left, room)) {
      const per = type.accrual_type === "per_cycle" ? ` for ${dayRange(c.from, c.to)}` : "";
      result.error = `Not enough ${type.name} left${per}: this takes ${n(want)}, ${Math.max(0, Math.min(left, room))} available`;
      return result;
    }
    for (const d of inCycle) {
      if (left >= unit && room >= unit) { left -= unit; room -= unit; }
      else { result.unpaidDates.push(d); result.unpaidDays += unit; }
    }
  }
  return result;
}

/** What one unused leave day is worth when it is paid out: a month's basic salary divided by 30, as most companies do. */
export const dayRate = (annualBasic: unknown) => Math.round((Number(annualBasic ?? 0) / 12 / 30) * 100) / 100;

export { daysIn, nextDay, one };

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

/** Fill empty dates only. Keep actual attendance for payroll reconciliation and leave cancellation. */
export async function markAttendanceOnLeave(admin: SupabaseClient, workspaceId: string, employeeId: string, dates: string[]) {
  if (!dates.length) return;
  await admin.from("hr_attendance").upsert(
    dates.map((date) => ({ workspace_id: workspaceId, employee_id: employeeId, date, status: "on_leave" })),
    { onConflict: "employee_id,date", ignoreDuplicates: true },
  );
  await pingHrms(workspaceId); // open attendance screens show the leave live
}

export async function clearAttendanceOnLeave(admin: SupabaseClient, employeeId: string, from: string, to: string) {
  await admin.from("hr_attendance").delete()
    .eq("employee_id", employeeId).eq("status", "on_leave").is("check_in",null).is("check_out",null).or("work_minutes.is.null,work_minutes.eq.0").gte("date", from).lte("date", to);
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
