import {readPages} from "@/app/api/hrms/attendance/_lib/pages";
import { createHash } from "node:crypto";
import { istToday } from "../../attendance/_lib/helpers";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import type { PayOptions } from "@/lib/hrms/pay-review";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasNoTimings, isFreelancer } from "@/lib/hrms/people";
import { computeMonthlyReports } from "../../attendance/_lib/reports";
import { cycleRange, daysIn } from "@/lib/hrms/cycle";

export interface PayrollSettings {
  basic_percent: number;
  hra_percent: number;
  pf_enabled: boolean;
  pf_wage_cap: number;
  esi_enabled: boolean;
  esi_gross_limit: number;
  pt_enabled: boolean;
  pt_amount: number;
  pt_threshold: number;
  tds_enabled: boolean;
  /** First day of the monthly cycle (1 = calendar month). */
  cycle_start_day: number;
  /** Joining within this many days of a cycle's start gives that cycle's leave. */
  joiner_cutoff_days: number;
  /** Joining on or before this day of the cycle's month gives that cycle's leave (0 = use joiner_cutoff_days). */
  joiner_cutoff_day: number;
  /** Share of a day's pay held back for a day worked from home (0 = no cut). */
  wfh_cut_percent: number;
  /** Days in a pay month: 0 = the cycle's calendar days; a number (e.g. 25, as Keka) = that many days every cycle. */
  pay_days_basis: number;
  /** First payroll month professional tax is taken, "YYYY-MM" ("" = every month while it is on). */
  pt_from_month: string;
}

export const DEFAULT_SETTINGS: PayrollSettings = {
  basic_percent: 50, hra_percent: 40,
  pf_enabled: true, pf_wage_cap: 15000,
  esi_enabled: true, esi_gross_limit: 21000,
  pt_enabled: true, pt_amount: 200, pt_threshold: 15000,
  tds_enabled: true,
  cycle_start_day: 1, joiner_cutoff_days: 10, joiner_cutoff_day: 0,
  wfh_cut_percent: 20,
  pay_days_basis: 0,
  pt_from_month: "",
};

export async function loadSettings(admin: SupabaseClient, workspaceId: string): Promise<PayrollSettings> {
  const { data, error } = await admin.from("hr_payroll_settings").select("*").eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return DEFAULT_SETTINGS;
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof PayrollSettings)[]) {
    if (data[k] !== null && data[k] !== undefined) (out as Record<string, unknown>)[k] = typeof DEFAULT_SETTINGS[k] === "number" ? Number(data[k]) : data[k];
  }
  return out;
}

const PT_TOP_SLAB = 20000, PT_MIDDLE = 150;
/** Professional tax only from its start month on. */
export const ptOn = (s: PayrollSettings, year: number, month: number) =>
  s.pt_enabled && (!s.pt_from_month || `${year}-${String(month).padStart(2, "0")}` >= s.pt_from_month);

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Annual income tax under India's new regime (FY 2025-26): ₹75k standard deduction,
 * 87A rebate up to ₹12L taxable income, 4% health & education cess.
 */
export function annualTaxNewRegime(annualGross: number): number {
  const taxable = Math.max(0, annualGross - 75000);
  if (taxable <= 1200000) return 0;
  const slabs: [number, number][] = [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]];
  let tax = 0;
  let prev = 0;
  for (const [limit, rate] of slabs) {
    if (taxable > prev) tax += (Math.min(taxable, limit) - prev) * rate;
    prev = limit;
  }
  return tax * 1.04;
}

export interface TaxDeclaration {
  regime: "new" | "old";
  sec_80c: number; sec_80d: number; sec_80ccd_1b: number; home_loan_interest: number;
  annual_rent_paid: number; metro_city: boolean; other_deductions: number;
}

/**
 * Annual income tax under the old regime: ₹50k standard deduction, HRA exemption,
 * capped Chapter VI-A deductions, 87A rebate up to ₹5L taxable income, 4% cess.
 */
export function annualTaxOldRegime(annualGross: number, annualBasic: number, annualHra: number, d: TaxDeclaration): number {
  const hraExempt = d.annual_rent_paid > 0
    ? Math.max(0, Math.min(annualHra, d.annual_rent_paid - 0.1 * annualBasic, annualBasic * (d.metro_city ? 0.5 : 0.4)))
    : 0;
  const deductions = 50000 + hraExempt
    + Math.min(Number(d.sec_80c) || 0, 150000)
    + Math.min(Number(d.sec_80d) || 0, 100000)
    + Math.min(Number(d.sec_80ccd_1b) || 0, 50000)
    + Math.min(Number(d.home_loan_interest) || 0, 200000)
    + Math.max(0, Number(d.other_deductions) || 0);
  const taxable = Math.max(0, annualGross - deductions);
  if (taxable <= 500000) return 0;
  const slabs: [number, number][] = [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]];
  let tax = 0;
  let prev = 0;
  for (const [limit, rate] of slabs) {
    if (taxable > prev) tax += (Math.min(taxable, limit) - prev) * rate;
    prev = limit;
  }
  return tax * 1.04;
}

/** Indian financial year label for a pay month, e.g. Oct 2026 → "2026-27". */
export function financialYear(month: number, year: number): string {
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

interface Employee { id: string; salary_ctc: number | null; salary_basic: number | null; date_of_joining?: string | null; date_of_exit?: string | null; employment_type?: string | null; time_type?: string | null; wfh_cut_percent?: number | null }

export interface PayslipDraft {
  employee_id: string;
  days_in_month: number;
  days_worked: number;
  days_lop: number;
  basic_salary: number;
  hra: number;
  special_allowance: number;
  other_earnings: number;
  leave_payout: number;
  wfh_days: number;
  wfh_cut: number;
  gross_salary: number;
  pf_employee: number;
  pf_employer: number;
  esi_employee: number;
  professional_tax: number;
  income_tax_tds: number;
  other_deductions: number;
  total_deductions: number;
  net_salary: number;
}

/** Pure salary computation for one employee/month. */
export function computePayslip(
  emp: Employee,
  s: PayrollSettings,
  daysInMonth: number,
  lopDays: number,
  reimbursements: number,
  loanEmi: number,
  declaration: TaxDeclaration | null = null,
  extra: { daysOutside?: number; leavePayout?: number; wfhDays?: number; wfhCutDays?: number } = {},
): PayslipDraft {
  const monthlyCtc = Number(emp.salary_ctc ?? 0) / 12;
  const basicFull = emp.salary_basic ? Number(emp.salary_basic) / 12 : monthlyCtc * (s.basic_percent / 100);
  const hraFull = basicFull * (s.hra_percent / 100);
  // Employer PF is part of CTC, so it is carved out before the special allowance.
  const employerPfFull = s.pf_enabled ? Math.min(basicFull, s.pf_wage_cap) * 0.12 : 0;
  const specialFull = Math.max(0, monthlyCtc - basicFull - hraFull - employerPfFull);
  const fullGross = basicFull + hraFull + specialFull;

  // Pay month: the cycle's calendar days, or a fixed number of days (Keka uses 25 whatever the cycle's length).
  // With a fixed basis, a partial month is scaled to it (employed calendar days x basis / calendar days)
  // and each LOP or WFH-cut day counts as one of those days.
  const basis = s.pay_days_basis > 0 ? s.pay_days_basis : daysInMonth;
  // Days before joining or after leaving are not paid, but they are not loss of pay either.
  const calendarEmployed = Math.max(0, daysInMonth - (extra.daysOutside ?? 0));
  const employed = daysInMonth > 0 ? r2(calendarEmployed * basis / daysInMonth) : 0;
  const leavePayout = extra.leavePayout ?? 0;
  const lop = Math.min(Math.max(lopDays, 0), employed);
  // Work from home: a share of each WFH day's pay is held back (wfhCutDays = days x cut %).
  const wfhCutDays = Math.min(Math.max(extra.wfhCutDays ?? 0, 0), employed - lop);
  const factor = basis > 0 ? (employed - lop - wfhCutDays) / basis : 1;
  const wfhCut = basis > 0 ? fullGross * wfhCutDays / basis : 0;
  const basic = basicFull * factor;
  const hra = hraFull * factor;
  const special = specialFull * factor;
  const salaryGross = basic + hra + special;
  const gross = salaryGross + reimbursements + leavePayout;

  const pfEmployee = s.pf_enabled ? Math.min(basic, s.pf_wage_cap) * 0.12 : 0;
  const pfEmployer = pfEmployee;
  const esi = s.esi_enabled && fullGross <= s.esi_gross_limit ? salaryGross * 0.0075 : 0;
  // Telangana slabs: the full amount (Rs 200) above Rs 20,000 of monthly gross, Rs 150 above the threshold (Rs 15,000), nothing below.
  const pt = !s.pt_enabled ? 0 : salaryGross > PT_TOP_SLAB ? s.pt_amount : salaryGross > s.pt_threshold ? Math.min(PT_MIDDLE, s.pt_amount) : 0;
  const annualTax = declaration?.regime === "old"
    ? annualTaxOldRegime(fullGross * 12, basicFull * 12, hraFull * 12, declaration)
    : annualTaxNewRegime(fullGross * 12);
  const tds = s.tds_enabled ? annualTax / 12 : 0;
  const totalDeductions = pfEmployee + esi + pt + tds + loanEmi;

  return {
    employee_id: emp.id,
    days_in_month: basis,
    // The payslip table keeps one decimal (16.67 days shows as 16.7, as in Keka); pay above uses the exact days.
    days_worked: Math.round((employed - lop) * 10) / 10,
    days_lop: Math.round(lop * 10) / 10,
    basic_salary: r2(basic),
    hra: r2(hra),
    special_allowance: r2(special),
    other_earnings: r2(reimbursements),
    leave_payout: r2(leavePayout),
    wfh_days: r2(extra.wfhDays ?? 0),
    wfh_cut: r2(wfhCut),
    gross_salary: r2(gross),
    pf_employee: r2(pfEmployee),
    pf_employer: r2(pfEmployer),
    esi_employee: r2(esi),
    professional_tax: r2(pt),
    income_tax_tds: r2(tds),
    other_deductions: r2(loanEmi),
    total_deductions: r2(totalDeductions),
    net_salary: r2(gross - totalDeductions),
  };
}

/** Computes (or recomputes) every payslip for a run. Side effects on loans/expenses happen on approval. */
export async function previewRun(
  admin: SupabaseClient,
  workspaceId: string,
  run: { id: string; month: number; year: number },
  options: PayOptions,
) {
  const loaded = await loadSettings(admin, workspaceId);
  const settings = { ...loaded, pt_enabled: ptOn(loaded, run.year, run.month) };
  const cycle = cycleRange(run.year, run.month, settings.cycle_start_day);
  const daysInMonth = daysIn(cycle.from, cycle.to);

  const { data: employees, error } = await admin
    .from("hr_employees")
    .select("id, employee_code, full_name, status, bank_account_number, salary_ctc, salary_basic, probation_salary_ctc, probation_salary_basic, probation_end_date, date_of_joining, date_of_exit, employment_type, time_type, wfh_cut_percent")
    .eq("workspace_id", workspaceId)
    .order("id");
  if (error) throw new Error(error.message);
  if ((employees?.length??0)>=1000) throw new Error("Employee roster may be truncated.");
  const archive=await admin.from("hr_exits")
    .select("id,employee_id,employment_started_on,last_working_day,next_joined_on,fnf_status,fnf_amount")
    .eq("workspace_id",workspaceId).eq("status","completed").not("next_joined_on","is",null)
    .lte("employment_started_on",cycle.to).gte("last_working_day",cycle.from).order("employment_started_on");
  if (archive.error) throw new Error(archive.error.code==="42703"?"Payroll review requires setup 78.":archive.error.message);
  if ((archive.data?.length??0)>=1000) throw new Error("Employment history may be incomplete.");
  type Period={from:string;to:string};
  const periods: Record<string,Period[]>={};
  const historyById=new Map<string,{id:string;stamp:string;from:string;to:string;amount:number;reviewed:boolean}[]>();
  const omitted:{id:string;name:string;reason:string}[]=[];
  const roster=employees??[];
  const emps=roster.filter(e=>{
    const ranges:Period[]=[];
    const omit=(reason:string)=>{omitted.push({id:e.id,name:e.full_name||e.employee_code,reason});return false};
    if(isFreelancer(e))return omit("Freelancer");
    const prior=(archive.data??[]).filter(x=>x.employee_id===e.id);
    const current=(!e.date_of_joining||e.date_of_joining<=cycle.to) && (!e.date_of_exit||e.date_of_exit>=cycle.from);
    if(!current && !prior.length && !(e.status==="active"&&e.date_of_exit))return omit("Outside cycle");
    const clamp=(from:string,to:string)=>({from:from>cycle.from?from:cycle.from,to:to<cycle.to?to:cycle.to});
    const previous=prior.map(x=>{
      const period=clamp(x.employment_started_on,x.last_working_day);
      const stamp=JSON.stringify([e.id,x.id,period,x.next_joined_on,x.fnf_status,x.fnf_amount,e.salary_ctc,e.salary_basic,e.time_type]);
      const choice=options.service?.[x.id];
      const reviewed=!!(choice && choice.stamp===stamp && ["include","settled"].includes(choice.decision)
        && typeof choice.reason==="string" && choice.reason.trim() && x.fnf_status==="settled");
      if(reviewed && choice?.decision==="include")ranges.push(period);
      return {...period,id:x.id,amount:Number(x.fnf_amount),stamp,reviewed};
    });
    if(current)ranges.push(clamp(e.date_of_joining||cycle.from,e.date_of_exit||cycle.to));
    periods[e.id]=ranges;
    historyById.set(e.id,previous);
    return true;
  });
  // Probation pay: days in the cycle up to the probation end use the probation salary, the rest the normal one.
  for (const e of emps) {
    const pc = Number(e.probation_salary_ctc ?? 0);
    if (!(pc > 0) || !e.probation_end_date || e.probation_end_date < cycle.from) continue;
    const share = e.probation_end_date >= cycle.to ? 1 : daysIn(cycle.from, e.probation_end_date) / daysInMonth;
    const pb = Number(e.probation_salary_basic ?? 0) > 0 ? Number(e.probation_salary_basic) : pc * Number(e.salary_basic ?? 0) / (Number(e.salary_ctc) || 1);
    e.salary_ctc = Math.round(pc * share + Number(e.salary_ctc ?? 0) * (1 - share));
    e.salary_basic = Math.round(pb * share + Number(e.salary_basic ?? 0) * (1 - share));
  }
  const ids = emps.map((e) => e.id);
  if (ids.length === 0) throw new Error("No eligible employees for this cycle.");

  const start = options.from || cycle.from;
  if (start < cycle.from || start > cycle.to || !/^\d{4}-\d{2}-\d{2}$/.test(start)
      || !Number.isFinite(Date.parse(start)) || new Date(start).toISOString().slice(0,10) !== start)
    throw new Error("Choose an attendance start date within this salary cycle.");
  const exclusions=options.exclusions ?? {};
  const excluded=(id:string)=>Object.hasOwn(exclusions,id);
  if(typeof exclusions!=="object" || Array.isArray(exclusions)) throw new Error("Invalid exclusion list");
  for(const [id,reason] of Object.entries(exclusions)){
    if(!ids.includes(id) || typeof reason!=="string" || !reason.trim() || reason.length>500)
      throw new Error("Every excluded employee needs a reason. Refresh if the roster changed.");
  }
  const included=ids.filter(id=>!excluded(id));
  const adjustments = options.adjustments ?? {};
  if (typeof adjustments !== "object" || Array.isArray(adjustments)) throw new Error("Invalid adjustments");
  for (const [id, item] of Object.entries(adjustments)) {
    if (!item || !included.includes(id) || !Number.isFinite(item.amount) || r2(item.amount) !== item.amount ||
        Math.abs(item.amount) > 1e8 || typeof item.reason !== "string" || !item.reason.trim())
      throw new Error("Check the adjustment amount, employee and reason.");
  }
  const reports = await computeMonthlyReports(admin, workspaceId, run.year, run.month, { employeeIds: ids, periods });
  if (reports.length !== ids.length) throw new Error("Attendance report is incomplete.");
  const lopByEmp = new Map<string, number>();
  const warnings = new Map<string, string[]>();
  const warn = (id: string, message: string) => warnings.set(id, [...(warnings.get(id) ?? []), message]);
  const coverage=new Map<string,{expected:number; accounted:number; missing:string[]; halfMissing:string[]; outside:number; unresolved:string[]; short:string[]; unpaid:string[]}>();
  for (const r of reports) {
    const id = r.employee.id;
    if(r.leaveConflicts.length) warn(id,"Check approved leave against attendance on "+r.leaveConflicts.join(", "));
    const days = Object.entries(r.daily);
    const expected=days.filter(([date,d])=>d.scheduled && date>=start).length;
    const missing=days.filter(([date,d])=>date>=start && d.missing).map(([date])=>date);
    const unresolved:string[]=[];
    const absent=days.reduce((n,[date,d])=>{
      if(!d.missing) return n+d.absenceDays;
      if(date<start) return n;
      const entry=options.gaps?.[id]?.[date];
      if(entry?.decision==="absent") return n+d.absenceDays;
      if(entry?.decision!=="paid" || typeof entry.reason!=="string" || !entry.reason.trim()) unresolved.push(date);
      return n;
    },0);
    coverage.set(id,{expected,accounted:expected-missing.length,missing,unresolved,halfMissing:missing.filter(date=>r.daily[date].absenceDays===0.5),
      outside:days.filter(([date,d])=>date<start && d.missing).length,
      short:days.filter(([date,d])=>!d.missing && d.absenceDays>0).map(([date])=>date),
      unpaid:days.filter(([,d])=>d.unpaidDays>0).map(([date])=>date)});
    if(options.attendance && unresolved.length) warn(id,unresolved.length+" unverified workdays");
    if (absent) warn(id, absent + " absent / short days");
    if (r.unpaid_leave_days) warn(id, r.unpaid_leave_days + " unpaid leave days");
    lopByEmp.set(id, (options.attendance ? absent : 0) + (options.unpaid ? r.unpaid_leave_days : 0));
  }
  const wfhIssues=new Map<string,string[]>();
  const wfh = options.wfh ? await wfhCuts(admin, workspaceId, emps.filter(e=>!excluded(e.id)), cycle, settings.wfh_cut_percent,
    (id,message)=>wfhIssues.set(id,[...(wfhIssues.get(id)??[]),message]),reports)
    : new Map<string,{days:number;cutDays:number}>();
  const scoped = (table: string) => admin.from(table).select("employee_id").eq("workspace_id", workspaceId).in("employee_id", ids);
  const pending = await Promise.all([
    readPages(()=>scoped("hr_leave_applications").or(REAL_LEAVE).in("status", ["pending","pending_l1","pending_l2"]).lte("from_date", cycle.to).gte("to_date", cycle.from)),
    readPages(()=>scoped("hr_attendance_corrections").eq("status","pending").gte("date", cycle.from).lte("date", cycle.to)),
    readPages(()=>scoped("hr_wfh_requests").eq("status","pending").lte("from_date", cycle.to).gte("to_date", cycle.from)),
    readPages(()=>scoped("hr_attendance").not("check_in","is",null).is("check_out",null).gte("date", start).lte("date",cycle.to)),
  ]);
  const labels = ["Pending leave", "Pending correction", "Pending WFH", "Missing clock-out"];
  pending.forEach(({data},i) => {
    for (const row of data ?? []) warn(row.employee_id, labels[i]);
  });

  const [payoutRes, expensesRes, loansRes, declRes] = await Promise.all([
    readPages(()=>admin.from("hr_leave_payouts").select("id, employee_id, amount").eq("workspace_id", workspaceId).eq("status", "pending").is("payroll_run_id",null).in("employee_id", ids)),
    readPages(()=>admin.from("hr_expense_claims").select("id, employee_id, amount").eq("workspace_id", workspaceId).eq("status", "approved").is("payroll_run_id", null).in("employee_id", ids)),
    readPages(()=>admin.from("hr_loans").select("id, employee_id, emi_amount, outstanding").eq("workspace_id", workspaceId).eq("status", "active").in("employee_id", ids)),
    // Rejected declarations are ignored; submitted ones count provisionally until HR verifies.
    readPages(()=>admin.from("hr_tax_declarations").select("*").eq("workspace_id", workspaceId)
      .eq("financial_year", financialYear(run.month, run.year)).neq("status", "rejected").in("employee_id", ids)),
  ]);
  for (const source of [payoutRes, expensesRes, loansRes, declRes]) {
    source.data.sort((a,b) => a.id.localeCompare(b.id));
  }
  const priorMonth = run.month === 1 ? 12 : run.month - 1;
  const priorYear = run.month === 1 ? run.year - 1 : run.year;
  const history = await readPages(()=>admin.from("hr_payslips").select("employee_id,month,year,net_salary,status,payroll_run_id")
    .eq("workspace_id",workspaceId).in("employee_id",ids)
    .or(`and(year.eq.${priorYear},month.eq.${priorMonth}),and(year.eq.${run.year},month.eq.${run.month})`));
  const declByEmp = new Map<string, TaxDeclaration>();
  for (const d of declRes.data ?? []) declByEmp.set(d.employee_id, d as TaxDeclaration);
  const reimb = new Map<string, number>();
  for (const e of expensesRes.data ?? []) reimb.set(e.employee_id, (reimb.get(e.employee_id) ?? 0) + Number(e.amount));
  const payout = new Map<string, number>();
  for (const p of payoutRes.data ?? []) payout.set(p.employee_id, (payout.get(p.employee_id) ?? 0) + Number(p.amount));
  const outside = (e: Employee) => daysInMonth-periods[e.id].reduce((n,p)=>n+daysIn(p.from,p.to),0);
  const emi = new Map<string, number>();
  for (const l of loansRes.data ?? []) {
    emi.set(l.employee_id, (emi.get(l.employee_id) ?? 0) + Math.min(Number(l.emi_amount), Number(l.outstanding)));
  }

  const candidates = emps.map((e) => ({
    ...computePayslip(e, settings, daysInMonth, lopByEmp.get(e.id) ?? 0, reimb.get(e.id) ?? 0, emi.get(e.id) ?? 0, declByEmp.get(e.id) ?? null,
      { daysOutside: outside(e), leavePayout: payout.get(e.id) ?? 0, wfhDays: wfh.get(e.id)?.days ?? 0, wfhCutDays: wfh.get(e.id)?.cutDays ?? 0 }),
    period_from: cycle.from,
    period_to: cycle.to,
    workspace_id: workspaceId,
    payroll_run_id: run.id,
    month: run.month,
    year: run.year,
    status: "draft",
  }));

  const rows = candidates.map((s,i) => {
    const e = emps[i];
    const amount = adjustments[e.id]?.amount ?? 0;
    const errors: string[] = [];
    const service=historyById.get(e.id)??[];
    const inactive=!["active","on_notice"].includes(e.status) && !e.date_of_exit;
    if(inactive && (typeof options.inactiveReviews?.[e.id]!=="string" || !options.inactiveReviews[e.id].trim()))
      errors.push("Inactive without an exit date. Verify inclusion or exclude with a reason.");
    if(service.some(x=>!x.reviewed)) errors.push("Reconcile prior service with final settlement");
    else if(!periods[e.id].length) errors.push("All service already settled. Exclude with a reason.");
    if(periods[e.id].some((p,index,list)=>p.from>p.to || (index>0 && list[index-1].to>=p.from)))
      errors.push("Check overlapping employment dates");
    if (!(Number(e.salary_ctc) > 0)) errors.push("Missing salary");
    if (!e.bank_account_number) warn(e.id,"Missing bank account");
    if (e.status === "active" && e.date_of_exit) errors.push("Active with exit date");
    if (e.status === "on_notice" && !e.date_of_exit) warn(e.id,"Notice without a last day");
    if (e.date_of_exit) warn(e.id, "Exit " + e.date_of_exit);
    if (e.date_of_joining && e.date_of_joining >= cycle.from) warn(e.id, "Joined " + e.date_of_joining);
    const previous = history.data.find(h => h.employee_id === e.id && h.month === priorMonth && ["final","paid"].includes(h.status));
    if (history.data.some(h => h.employee_id === e.id && h.month === run.month && (h.payroll_run_id !== run.id || h.status !== "draft")))
      errors.push("Existing payslip for this month");
    if (loansRes.data?.some(l => l.employee_id === e.id && (!(Number(l.emi_amount)>0) || !(Number(l.outstanding)>0))))
      errors.push("Invalid active loan");
    const report=reports.find(r=>r.employee.id===e.id);
    if (options.attendance && !hasNoTimings(e) && !report?.present_days)
      warn(e.id,"No recorded workdays");
    s.gross_salary = r2(s.gross_salary + Math.max(0,amount));
    s.total_deductions = r2(s.total_deductions + Math.max(0,-amount));
    s.net_salary = r2(s.gross_salary - s.total_deductions);
    Object.assign(s, { manual_adjustment: amount });
    if (!Number.isFinite(s.net_salary) || s.net_salary < 0) errors.push("Invalid net pay");
    if (previous && Number(previous.net_salary)!==s.net_salary) warn(e.id,"Previous net ₹"+previous.net_salary);
    if (s.net_salary === 0) warn(e.id,"Zero pay");
    const attendance=coverage.get(e.id)!;
    if(report?.unresolvedLeave.length) errors.push("Resolve conflicting leave and work records before payroll: "+report.unresolvedLeave.join(", "));
    if(options.attendance && attendance.unresolved.length) errors.push("Resolve missing workdays");
    const exceptions=[...new Set(wfhIssues.get(e.id))].sort();
    const issueKey=exceptions.join(" · ");
    if(issueKey && options.wfhReviews?.[e.id]!==issueKey) errors.push("Review WFH exceptions");
    return { id:e.id, code:e.employee_code, name:e.full_name || e.employee_code, excluded:excluded(e.id), attendance,service,inactive,
      dailyGross: r2(computePayslip(e,settings,daysInMonth,0,0,0,null).gross_salary/(settings.pay_days_basis>0?settings.pay_days_basis:daysInMonth)),
      conflictDates:report?.unresolvedLeave??[],hasLeaveConflicts:!!report?.leaveConflicts.length,noTimings:hasNoTimings(e),issueKey, errors:excluded(e.id)?[]:errors, warnings:[...new Set(warnings.get(e.id))].sort(),
      lop:s.days_lop, wfh:s.wfh_cut, net:s.net_salary, expenses:s.other_earnings, emi:s.other_deductions, payout:s.leave_payout };
  });
  const slips=candidates.filter(s=>!excluded(s.employee_id));
  const totals = slips.reduce(
    (t, s) => ({ g: t.g + s.gross_salary, d: t.d + s.total_deductions, n: t.n + s.net_salary }),
    { g: 0, d: 0, n: 0 },
  );
  const payable=(row:{employee_id:string})=>!excluded(row.employee_id);
  const plan = { version:2, options, slips, periods:included.map(id=>({id,ranges:periods[id]})),
    excluded:rows.filter(r=>r.excluded).map(r=>({id:r.id,reason:exclusions[r.id]})),
    expenses: expensesRes.data!.filter(payable), loans: loansRes.data!.filter(payable), payouts: payoutRes.data!.filter(payable),
    from:cycle.from, to:cycle.to, gross:r2(totals.g), deductions:r2(totals.d), net:r2(totals.n) };
  const token = createHash("sha256").update(JSON.stringify(plan, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k,value[k]])) : value)).digest("hex");
  // Retain supporting evidence from processing. Display-only changes must not invalidate approval.
  const evidence={settings,omitted,people:rows.map(r=>({id:r.id,name:r.name,code:r.code,attendance:r.attendance,wfh:r.issueKey}))};
  return { plan, evidence, review: { rows, omitted, token, cycle, net:plan.net, open:istToday() < cycle.to } };
}

/**
 * Days worked from home in the cycle, and how many days' pay that holds back.
 * The cut for a day: an approved WFH request covering it (its own % if the CEO set one),
 * else the person's own %, else the company %. Half days count as half.
 */
export async function wfhCuts(
  admin: SupabaseClient, workspaceId: string, emps: Employee[], cycle: { from: string; to: string }, companyPercent: number,
  warn: (id:string, message:string) => void = () => {},
  reports:Awaited<ReturnType<typeof computeMonthlyReports>>,
) {
  const out = new Map<string, { days: number; cutDays: number }>();
  const people = emps.filter((e) => !hasNoTimings(e));
  if (!people.length) return out;
  const own = new Map(people.map(e=>[e.id,e.wfh_cut_percent]));
  const reqs=await readPages(()=>admin.from("hr_wfh_requests").select("employee_id, from_date, to_date, cut_percent, status").eq("workspace_id", workspaceId)
    .in("status",["approved","pending","rejected"]).lte("from_date", cycle.to).gte("to_date", cycle.from).in("employee_id",people.map(e=>e.id)));

  for(const report of reports){
    const id=report.employee.id;
    if(!own.has(id))continue;
    const requests=(reqs.data??[]).filter(r=>r.employee_id===id);
    for(const [date,day] of Object.entries(report.daily)){
      if(day.leaveDays===1)continue;
      const related=requests.filter(r=>r.from_date<=date && date<=r.to_date);
      const matching=related.filter(r=>r.status==="approved");
      const weight=day.wfhDays;
      if(!weight){
        if(day.scheduled && matching.length) warn(id,date+" approved WFH without matching attendance (no WFH cut)");
        continue;
      }
      if (matching.length > 1) throw new Error("Resolve overlapping WFH approvals on " + date);
      const req = matching.find(r => r.cut_percent != null);
      const p = own.get(id);
      const percent = req ? Number(req.cut_percent) : p != null ? Number(p) : companyPercent;
      if(!matching.length){
        const state=related.some(r=>r.status==="rejected")?"rejected":related.length?"pending":"unrequested";
        warn(id,date+" "+state+" WFH ("+percent+"% cut)");
      }
      const cur = out.get(id) ?? { days: 0, cutDays: 0 };
      cur.days += weight;
      cur.cutDays += weight * Math.min(Math.max(percent, 0), 100) / 100;
      out.set(id, cur);
    }
  }
  return out;
}
