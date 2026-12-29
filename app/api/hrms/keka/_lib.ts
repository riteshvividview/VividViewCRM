import {approvedDates} from "../attendance/_lib/payroll-lock";
import { hasNoTimings, isFreelancer } from "@/lib/hrms/people";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_DEDUCTION, leaveKind, REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { getCycleRules, istToday } from "../attendance/_lib/helpers";
import { datesBetween, earnedDays, leaveYear } from "../leaves/_lib";

/**
 * Keka HR, read only. Every call here is a GET (plus the token request).
 * Nothing is ever written back to Keka.
 */

export function kekaConfigured() {
  return !!(process.env.KEKA_COMPANY && process.env.KEKA_CLIENT_ID && process.env.KEKA_CLIENT_SECRET && process.env.KEKA_API_KEY);
}

let cached: { token: string; until: number } | null = null;

async function token(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const res = await fetch("https://login.keka.com/connect/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "kekaapi", scope: "kekaapi",
      client_id: process.env.KEKA_CLIENT_ID!, client_secret: process.env.KEKA_CLIENT_SECRET!, api_key: process.env.KEKA_API_KEY!,
    }),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error("Keka refused the login. Check the Keka keys.");
  cached = { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 300) * 1000 };
  return cached.token;
}

const base = () => `https://${process.env.KEKA_COMPANY}.keka.com/api/v1/`;

// Keka allows 50 calls a minute. Stay under it and wait when told to slow down.
const recent: number[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function pace() {
  for (;;) {
    while (recent.length && recent[0] < Date.now() - 60000) recent.shift();
    if (recent.length < 45) { recent.push(Date.now()); return; }
    await wait(recent[0] + 60500 - Date.now());
  }
}

/** One GET. Returns the parsed body. */
export async function kekaGet<T = unknown>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await pace();
    const res = await fetch(base() + path, { headers: { Authorization: `Bearer ${await token()}`, accept: "application/json" }, cache: "no-store" });
    const text = await res.text();
    const limited = res.status === 429 || /quota exceeded/i.test(text);
    if (limited && attempt < 3) { await wait(20000); continue; }
    if (!res.ok || limited) throw new Error(`Keka ${path.split("?")[0]} answered ${limited ? "too many calls" : res.status}`);
    return JSON.parse(text) as T;
  }
}

/** Every page of a list. */
export async function kekaAll<T = Record<string, unknown>>(path: string, pageSize = 200): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page < 200; page++) {
    const j = await kekaGet<{ data?: T[]; totalPages?: number }>(`${path}${path.includes("?") ? "&" : "?"}pageNumber=${page}&pageSize=${pageSize}`);
    const rows = Array.isArray(j) ? (j as T[]) : j.data ?? [];
    out.push(...rows);
    if (Array.isArray(j) || rows.length < pageSize || (j.totalPages && page >= j.totalPages)) break;
  }
  return out;
}

/** Splits [from, to] into windows of `days`. Keka refuses long date ranges. */
export function windows(from: string, to: string, days: number): [string, string][] {
  const out: [string, string][] = [];
  let a = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (a <= end) {
    const b = new Date(Math.min(end.getTime(), a.getTime() + (days - 1) * 86400000));
    out.push([a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)]);
    a = new Date(b.getTime() + 86400000);
  }
  return out;
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d\d-\d\d/.test(v) && !v.startsWith("0001") ? v.slice(0, 10) : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const GENDER: Record<number, string> = { 1: "male", 2: "female" };
const MARITAL: Record<number, string> = { 0: "single", 1: "married" };
const BLOOD: Record<number, string> = { 1: "A+", 2: "A-", 3: "B+", 4: "B-", 5: "AB+", 6: "AB-", 7: "O+", 8: "O-" };
const EXIT: Record<number, string> = { 1: "resignation", 2: "termination" };
const addr = (a: Record<string, unknown> | null | undefined) =>
  a ? [a.addressLine1, a.addressLine2, a.city, a.state, a.zip].map(str).filter(Boolean).join(", ") || null : null;
const noticeDays = (n: { noticePeriodDuration?: { unit?: number; duration?: number } } | null | undefined) => {
  const d = n?.noticePeriodDuration;
  if (!d?.duration) return null;
  return Math.round(d.duration * (d.unit === 1 ? 7 : d.unit === 2 ? 30 : 1)); // 0 days, 1 weeks, 2 months
};

/** "VV - 006" -> "VV-006", "013" -> "VV-013". */
export function cleanCode(v: unknown): string | null {
  const t = String(v ?? "").toUpperCase().replace(/\s+/g, "");
  if (!t) return null;
  return /^\d+$/.test(t) ? `VV-${t.padStart(3, "0")}` : t;
}

export const PARTS = ["departments", "employees", "leave_types", "balances", "holidays", "leaves", "attendance", "history", "salaries", "bank", "payslips", "expenses"] as const;
export type Part = (typeof PARTS)[number];

export interface ImportOptions {
  parts: Part[];
  includeFormer: boolean;
  from: string;
  to: string;
  /** Sync: also refresh days that came from Keka (or have no punch yet), never days punched in this app. */
  refresh?: boolean;
}

/** Where a Keka punch was made: the place name and, for app punches, the address. Keka gives no map position. */
/**
 * An approved work-from-home request in Keka comes back as a made-up punch at the
 * shift's start and end (manualClockinType 4, place "WFH"), not a real clock-in.
 */
const wfhRequest = (p: Row | null | undefined) => p?.manualClockinType === 4 && /^wfh$/i.test(String(p?.premiseName ?? "").trim());

function kekaPlace(p: Row | null | undefined): Row | null {
  if (!p?.timestamp) return null;
  if (wfhRequest(p)) return { latitude: null, longitude: null, accuracy: null, address: "Work from home request (shift times)", place: "WFH request", request: "wfh", captured_at: p.timestamp, distance_meters: null, zone: null, source: "keka" };
  const a = p.locationAddress ?? {};
  const address = [a.addressLine1, a.addressLine2, a.city, a.state, a.zip].filter((x: unknown) => typeof x === "string" && x.trim()).join(", ");
  const place = typeof p.premiseName === "string" && p.premiseName.trim() ? p.premiseName.trim() : null;
  if (!place && !address) return null;
  return { latitude: null, longitude: null, accuracy: null, address: [place, address].filter(Boolean).join(" · "), place, captured_at: p.timestamp, distance_meters: null, zone: null, source: "keka" };
}

type Counts = Record<string, { added: number; updated: number; skipped: number }>;

/**
 * Brings Keka data in. Safe to run again: every row carries its keka_id, so a
 * second run updates instead of duplicating. Attendance never overwrites a day
 * that already exists in the app.
 */
export async function runImport(admin: SupabaseClient, workspaceId: string, opts: ImportOptions) {
  const counts: Counts = {};
  const problems: string[] = [];
  const c = (k: string) => (counts[k] ??= { added: 0, updated: 0, skipped: 0 });
  const want = (p: Part) => opts.parts.includes(p);

  /** Insert or update by (workspace_id, keka_id). */
  async function put(table: string, key: string, rows: Row[], label: string, locked?: (id:string,from:string,to:string)=>boolean) {
    if (!rows.length) return [] as Row[];
    const ids = rows.map((r) => r.keka_id);
    const had: Row[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.from(table).select(locked?(table==="hr_holidays"?"id,keka_id,date,holiday_type":"id,keka_id,employee_id,from_date,to_date"):"id,keka_id").eq("workspace_id", workspaceId).in("keka_id", ids.slice(i, i + 200));
      if(locked && error)throw new Error("Unable to check imported payroll history");
      had.push(...(data ?? []));
    }
    if(locked){
      // A corrected import can move a leave to another date or employee. Check both sides.
      const protectedIds=new Set(had.filter(r=>table==="hr_holidays"?r.holiday_type!=="optional" && locked("",String(r.date),String(r.date)):locked(String(r.employee_id),String(r.from_date),String(r.to_date))).map(r=>r.keka_id));
      c(label).skipped+=rows.filter(r=>protectedIds.has(r.keka_id)).length;
      rows=rows.filter(r=>!protectedIds.has(r.keka_id));
    }
    const idOf = new Map(had.map((r) => [r.keka_id, r.id]));
    const old = new Set(idOf.keys());
    const saved: Row[] = [];
    const cols = `id, keka_id${key ? ", " + key : ""}`;
    // The keka_id indexes are partial, so match by id: update rows we have, insert the rest.
    const existing = rows.filter((r) => idOf.has(r.keka_id)).map((r) => ({ ...r, id: idOf.get(r.keka_id) }));
    const fresh = rows.filter((r) => !idOf.has(r.keka_id));
    for (let i = 0; i < existing.length; i += 200) {
      const { data, error } = await admin.from(table).upsert(existing.slice(i, i + 200), { onConflict: "id" }).select(cols);
      if (error) problems.push(`${label}: ${error.message}`); else saved.push(...(data ?? []));
    }
    for (let i = 0; i < fresh.length; i += 200) {
      const { data, error } = await admin.from(table).insert(fresh.slice(i, i + 200)).select(cols);
      if (error) problems.push(`${label}: ${error.message}`); else saved.push(...(data ?? []));
    }
    for (const r of saved) c(label)[old.has(r.keka_id) ? "updated" : "added"]++;
    return saved;
  }

  /** New leave types one by one: the rules differ, so the rows don't have the same columns. */
  async function putEach(rows: Row[]) {
    const saved: Row[] = [];
    for (const r of rows) saved.push(...(await put("hr_leave_types", "name", [r], "leave_types")));
    return saved;
  }

  // ── Departments ──
  const deptByKeka = new Map<string, string>();
  const deptByName = new Map<string, string>();
  if (want("departments") || want("employees")) {
    const depts = await kekaAll<Row>("hris/departments");
    if (want("departments")) {
      const saved = await put("hr_departments", "name", depts.map((d) => ({ workspace_id: workspaceId, keka_id: d.id, name: str(d.name) ?? "Department", description: str(d.description) })), "departments");
      saved.forEach((s) => { deptByKeka.set(s.keka_id, s.id); deptByName.set(String(s.name).toLowerCase(), s.id); });
    } else {
      const { data } = await admin.from("hr_departments").select("id, keka_id, name").eq("workspace_id", workspaceId);
      (data ?? []).forEach((d) => { if (d.keka_id) deptByKeka.set(d.keka_id, d.id); deptByName.set(String(d.name).toLowerCase(), d.id); });
    }
  }

  // ── Employees ──
  const empByKeka = new Map<string, string>();
  const loadEmpMap = async () => {
    const { data } = await admin.from("hr_employees").select("id, keka_id").eq("workspace_id", workspaceId).not("keka_id", "is", null);
    (data ?? []).forEach((e) => empByKeka.set(e.keka_id, e.id));
  };
  let kekaPeople: Row[] = [];
  if (want("employees") || want("history")) kekaPeople = await kekaAll<Row>("hris/employees");

  if (want("employees")) {
    // Match people already in the app: keka_id, then login email, then employee code.
    const { data: ours } = await admin.from("hr_employees").select("id, user_id, keka_id, employee_code, work_email, employment_type, time_type").eq("workspace_id", workspaceId);
    const { data: profiles } = await admin.from("profiles").select("user_id, full_name").eq("workspace_id", workspaceId);
    const inWs = new Set((profiles ?? []).map((p) => p.user_id));
    const emailToUser = new Map<string, string>();
    for (let page = 1; page < 50; page++) {
      const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      for (const u of data?.users ?? []) if (u.email && inWs.has(u.id)) emailToUser.set(u.email.toLowerCase(), u.id);
      if (!data || data.users.length < 1000) break;
    }
    const byKeka = new Map((ours ?? []).filter((e) => e.keka_id).map((e) => [e.keka_id, e]));
    const byUser = new Map((ours ?? []).filter((e) => e.user_id).map((e) => [e.user_id, e]));
    const byCode = new Map((ours ?? []).map((e) => [String(e.employee_code).toLowerCase(), e]));
    const byEmail = new Map((ours ?? []).filter((e) => e.work_email).map((e) => [String(e.work_email).toLowerCase(), e]));

    // Someone can sign in here with another email than in Keka. Then a full name that fits exactly one person on both sides decides.
    const nameKey = (v: unknown) => String(v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
    const current = kekaPeople.filter((p) => p.employmentStatus === 0);
    const kekaEmails = new Set(kekaPeople.map((p) => str(p.email)?.toLowerCase()).filter(Boolean));
    const emailOf = new Map([...emailToUser].map(([e, u]) => [u, e]));
    const userByName = (name: string) => {
      const here = (profiles ?? []).filter((p) => nameKey(p.full_name) === nameKey(name));
      const there = current.filter((p) => nameKey(p.displayName) === nameKey(name));
      const id = here.length === 1 && there.length === 1 ? here[0].user_id as string : null;
      return id && !kekaEmails.has(emailOf.get(id) ?? "") ? id : null;
    };

    // Codes already used by someone who is not this person.
    const takenCodes = new Set<string>();
    const first: Row[] = [];
    for (const p of kekaPeople) {
      const working = p.employmentStatus === 0;
      if (!working && !opts.includeFormer) { c("employees").skipped++; continue; }
      const email = str(p.email)?.toLowerCase() ?? null;
      const userId = (email ? emailToUser.get(email) : undefined) ?? (working ? userByName(p.displayName ?? "") : null);
      const code = cleanCode(p.employeeNumber);
      // A code can be reused after someone leaves, so only current staff match by code.
      const match = byKeka.get(p.id) ?? (userId ? byUser.get(userId) : undefined) ?? (email ? byEmail.get(email) : undefined) ?? (working && code ? byCode.get(code.toLowerCase()) : undefined);
      const name = str(p.displayName) ?? [str(p.firstName), str(p.lastName)].filter(Boolean).join(" ");
      const row: Row = {
        workspace_id: workspaceId,
        keka_id: p.id,
        full_name: name || null,
        work_email: email,
        work_phone: str(p.workPhone),
        designation: str(p.jobTitle?.title),
        department_id: (p.groups ?? []).filter((g: Row) => g.groupType === 2).map((g: Row) => deptByKeka.get(g.id) ?? deptByName.get(String(g.title ?? "").toLowerCase())).find(Boolean) ?? null,
        date_of_joining: day(p.joiningDate) ?? new Date().toISOString().slice(0, 10),
        date_of_exit: working ? null : day(p.exitDate),
        resignation_date: day(p.resignationSubmittedDate),
        exit_reason: str(p.exitReason),
        status: working ? (day(p.exitDate) ? "on_notice" : "active") : "terminated",
        date_of_birth: day(p.dateOfBirth),
        nationality: str(p.nationality),
        attendance_number: str(p.attendanceNumber),
        job_level: str(p.bandInfo?.title) ?? str(p.payGradeInfo?.title),
        leave_plan: str(p.leavePlanInfo?.title),
        groups: (p.groups ?? []).map((g: Row) => ({ id: g.id, title: g.title, type: g.groupType })),
        probation_end_date: day(p.probationEndDate),
        in_probation: p.inProbation === true,
        gender: GENDER[p.gender] ?? null,
        marital_status: MARITAL[p.maritalStatus] ?? null,
        blood_group: BLOOD[p.bloodGroup] ?? null,
        phone: str(p.mobilePhone),
        personal_email: str(p.personalEmail),
        current_address: addr(p.currentAddress),
        permanent_address: addr(p.permanentAddress),
        notice_period_days: noticeDays(p.noticePeriod),
        employment_type: /intern/i.test(p.jobTitle?.title ?? "") ? "intern" : p.timeType === 0 ? "part_time" : "full_time",
        time_type: p.timeType === 0 ? "part_time" : "full_time",
        worker_type: p.workerType === 2 ? "contingent" : "permanent",
        exit_type: working ? null : EXIT[p.exitType] ?? null,
      };
      if (match) {
        row.id = match.id;
        row.employee_code = code && !takenCodes.has(code.toLowerCase()) ? code : match.employee_code;
        if (!match.user_id && userId && !byUser.has(userId)) row.user_id = userId;
        // An empty value in Keka never wipes one filled in here. Leaving details are the exception: they do get cleared.
        // Set here, unknown to Keka: freelancers and people without timings stay that way.
        if (isFreelancer(match)) delete row.employment_type;
        if (hasNoTimings(match)) delete row.time_type;
        for (const k of Object.keys(row)) if (row[k] == null && !["date_of_exit", "resignation_date", "exit_reason", "exit_type"].includes(k)) delete row[k];
      } else {
        row.user_id = userId && !byUser.has(userId) ? userId : null;
        row.employee_code = code ?? `KEKA-${String(p.id).slice(0, 8)}`;
        if (takenCodes.has(row.employee_code.toLowerCase())) row.employee_code = `${row.employee_code}-${String(p.id).slice(0, 4).toUpperCase()}`;
      }
      takenCodes.add(String(row.employee_code).toLowerCase());
      first.push(row);
    }
    // Existing rows update by id; new rows insert.
    for (const row of first) {
      const isNew = !row.id;
      const { data, error } = isNew
        ? await admin.from("hr_employees").insert(row).select("id").single()
        : await admin.from("hr_employees").update(row).eq("id", row.id).select("id").single();
      if (error) { problems.push(`employee ${row.employee_code}: ${error.message}`); c("employees").skipped++; continue; }
      empByKeka.set(row.keka_id, data.id);
      c("employees")[isNew ? "added" : "updated"]++;
    }
    // Managers, now that everyone has an id.
    for (const p of kekaPeople) {
      const id = empByKeka.get(p.id);
      if (!id) continue;
      const l1 = empByKeka.get(p.reportsTo?.id ?? "") ?? null;
      const l2 = empByKeka.get(p.l2Manager?.id ?? "") ?? null;
      if (l1 || l2) await admin.from("hr_employees").update({ reporting_manager_id: l1, l2_manager_id: l2 }).eq("id", id);
    }
  } else {
    await loadEmpMap();
  }

  // ── Leave types ──
  const typeByKeka = new Map<string, string>();
  const typeByName = new Map<string, string>(); // balances use their own type ids, so names are the fallback
  if (want("leave_types") || want("balances") || want("leaves")) {
    const types = await kekaAll<Row>("time/leavetypes");
    if (want("leave_types")) {
      // A leave type that was added in the app already: link it instead of making a second one.
      const { data: own } = await admin.from("hr_leave_types").select("id, name, keka_id").eq("workspace_id", workspaceId);
      const linked = new Set((own ?? []).map((r) => r.keka_id).filter(Boolean));
      const free = (own ?? []).filter((r) => !r.keka_id);
      for (const t of types) {
        const id = t.identifier ?? t.id, name = str(t.name) ?? "Leave";
        if (linked.has(id)) continue;
        const at = free.findIndex((r) => String(r.name).toLowerCase() === name.toLowerCase() || (leaveKind(name) && leaveKind(r.name)?.kind === leaveKind(name)?.kind));
        if (at >= 0) await admin.from("hr_leave_types").update({ keka_id: id }).eq("id", free.splice(at, 1)[0].id);
      }
      const { data: codes } = await admin.from("hr_leave_types").select("code, keka_id").eq("workspace_id", workspaceId);
      const taken = new Set((codes ?? []).filter((r) => !r.keka_id).map((r) => r.code));
      const rows = types.map((t) => {
        let code = (str(t.name) ?? "LEAVE").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() || "LV";
        if (taken.has(code)) code = `${code}K`;
        taken.add(code);
        return { workspace_id: workspaceId, keka_id: t.identifier ?? t.id, name: str(t.name) ?? "Leave", code, is_paid: t.isPaid !== false };
      });
      // A second run keeps the code chosen the first time.
      const { data: had } = await admin.from("hr_leave_types").select("keka_id, code").eq("workspace_id", workspaceId).not("keka_id", "is", null);
      const keep = new Map((had ?? []).map((r) => [r.keka_id, r.code]));
      rows.forEach((r) => { if (keep.has(r.keka_id)) r.code = keep.get(r.keka_id); });
      // New ones get the company's rules. Types it doesn't use come in switched off, so old leave keeps its name.
      for (const r of rows as Row[]) if (!keep.has(r.keka_id)) Object.assign(r, leaveKind(r.name)?.set ?? { is_active: false });
      const fresh = (rows as Row[]).filter((r) => !keep.has(r.keka_id));
      const known = (rows as Row[]).filter((r) => keep.has(r.keka_id));
      [...(await putEach(fresh)), ...(await put("hr_leave_types", "name", known, "leave_types"))].forEach((s) => { typeByKeka.set(s.keka_id, s.id); typeByName.set(String(s.name).toLowerCase(), s.id); });
    } else {
      const { data } = await admin.from("hr_leave_types").select("id, keka_id, name").eq("workspace_id", workspaceId);
      (data ?? []).forEach((t) => { if (t.keka_id) typeByKeka.set(t.keka_id, t.id); typeByName.set(String(t.name).toLowerCase(), t.id); });
    }
  }

  // ── Leave balances (this year) ──
  if (want("balances")) {
    const today = istToday();
    const [rules, { data: typeRows }, { data: joinRows }] = await Promise.all([
      getCycleRules(admin, workspaceId),
      admin.from("hr_leave_types").select("id, accrual_type, days_per_year").eq("workspace_id", workspaceId),
      admin.from("hr_employees").select("id, date_of_joining").eq("workspace_id", workspaceId),
    ]);
    const typeInfo = new Map((typeRows ?? []).map((t) => [t.id, t]));
    const joined = new Map((joinRows ?? []).map((e) => [e.id, e.date_of_joining as string | null]));
    const rows: Row[] = [];
    for (const p of await kekaAll<Row>("time/leavebalance")) {
      const emp = empByKeka.get(p.employeeIdentifier);
      if (!emp) continue;
      for (const b of p.leaveBalance ?? []) {
        const type = typeByKeka.get(b.leaveTypeId) ?? typeByName.get(String(b.leaveTypeName ?? "").toLowerCase());
        if (!type) { c("balances").skipped++; continue; }
        const info = typeInfo.get(type);
        if (info?.accrual_type === "per_cycle") { c("balances").skipped++; continue; } // counted from the leave itself
        // Leave given once a year has no accrued amount in Keka, only what is left.
        const accrued = Number(b.annualQuota) > 0 && b.availableBalance != null ? Number(b.availableBalance) + Number(b.consumedAmount ?? 0) : Number(b.accruedAmount ?? 0);
        const base = { workspace_id: workspaceId, employee_id: emp, leave_type_id: type, year: leaveYear(info?.accrual_type, today, rules), used_days: Number(b.consumedAmount ?? 0) };
        if (info?.accrual_type === "monthly_accrual" || info?.accrual_type === "quarterly_accrual") {
          // It keeps growing here every cycle or quarter; the difference makes today's balance the same as in Keka.
          const total = Number(info.days_per_year ?? 0);
          rows.push({ ...base, total_days: total, carried_forward_days: accrued - earnedDays(total, info.accrual_type, today, joined.get(emp), rules) });
        } else rows.push({ ...base, total_days: accrued, carried_forward_days: 0 });
      }
    }
    for (let i = 0; i < rows.length; i += 200) {
      const { error, data } = await admin.from("hr_leave_balances").upsert(rows.slice(i, i + 200), { onConflict: "employee_id,leave_type_id,year" }).select("id");
      if (error) problems.push(`balances: ${error.message}`); else c("balances").updated += data?.length ?? 0;
    }
  }

  // ── Holidays ──
  if (want("holidays")) {
    const cals = await kekaAll<Row>("time/holidayscalendar");
    const years: number[] = [];
    for (let y = Number(opts.from.slice(0, 4)); y <= Number(opts.to.slice(0, 4)) + 1; y++) years.push(y);
    const rows: Row[] = [];
    for (const cal of cals) for (const y of years) {
      const list = await kekaAll<Row>(`time/holidayscalendar/${cal.id}/holidays?calendarYear=${y}`);
      for (const h of list) if (day(h.date)) rows.push({ workspace_id: workspaceId, keka_id: h.id, name: str(h.name) ?? "Holiday", date: day(h.date), holiday_type: h.isFloater ? "optional" : "company" });
    }
    const locked=await approvedDates(admin,workspaceId,"1900-01-01","9999-12-31");
    const allowed=rows.filter(r=>r.holiday_type==="optional"||!locked(null,String(r.date)));
    c("holidays").skipped+=rows.length-allowed.length;
    await put("hr_holidays", "", allowed, "holidays",(_,date)=>locked(null,date));
  }

  // ── Leave history ──
  if (want("leaves")) {
    const status: Record<number, string> = { 0: "pending", 1: "approved", 2: "rejected", 3: "cancelled" };
    const unpaidTypes = new Set(((await admin.from("hr_leave_types").select("id").eq("workspace_id", workspaceId).eq("is_paid", false)).data ?? []).map((t) => t.id));
    const rows: Row[] = [];
    for (const [a, b] of windows(opts.from, opts.to, 10)) {
      for (const l of await kekaAll<Row>(`time/leaverequests?from=${a}&to=${b}`)) {
        const emp = empByKeka.get(l.employeeIdentifier);
        const sel = (l.selection ?? [])[0];
        const type = typeByKeka.get(sel?.leaveTypeIdentifier);
        const from = day(l.fromDate), to = day(l.toDate);
        if (!emp || !type || !from || !to) { c("leaves").skipped++; continue; }
        let reason = str(l.note) ?? str(l.leaveReason);
        // A deduction that was changed into real leave is leave, not a deduction.
        if (reason?.startsWith(AUTO_DEDUCTION) && !unpaidTypes.has(type)) reason = `Keka: ${reason}`;
        const days = (l.selection ?? []).reduce((s: number, x: Row) => s + Number(x.count ?? 0), 0) || 1;
        rows.push({
          workspace_id: workspaceId, keka_id: l.id, employee_id: emp, leave_type_id: type, from_date: from, to_date: to,
          days_count: days, is_half_day: days < 1, half_day_session: days < 1 ? (l.fromSession === 1 ? "second_half" : "first_half") : null,
          reason, status: status[l.status] ?? "pending",
          rejection_reason: l.status === 2 ? str(l.cancelRejectReason) : null,
          cancel_reason: l.status === 3 ? str(l.cancelRejectReason) : null,
          created_at: l.requestedOn ?? undefined,
        });
      }
    }
    const unique = [...new Map(rows.map((r) => [r.keka_id, r])).values()];
    if(unique.length){
      const locked=await approvedDates(admin,workspaceId,"1900-01-01","9999-12-31");
      const allowed=unique.filter(r=>!locked(String(r.employee_id),String(r.from_date),String(r.to_date)));
      c("leaves").skipped+=unique.length-allowed.length;
      await put("hr_leave_applications", "", allowed, "leaves",locked);
    }
  }

  // ── Attendance ── never replaces a day already in the app.
  if (want("attendance")) {
    const rows: Row[] = [];
    // Keka doesn't say on the day itself that someone was on leave, so look at the approved leave (a 1000 at a time).
    const onLeave = new Set<string>();
    for (let i = 0; ; i += 1000) {
      const { data } = await admin.from("hr_leave_applications").select("employee_id, from_date, to_date, is_half_day").eq("workspace_id", workspaceId)
        .eq("status", "approved").or(REAL_LEAVE).lte("from_date", opts.to).gte("to_date", opts.from).order("id").range(i, i + 999);
      for (const l of data ?? []) if (!l.is_half_day) for (const d of datesBetween(l.from_date, l.to_date)) onLeave.add(`${l.employee_id}:${d}`);
      if ((data?.length ?? 0) < 1000) break;
    }
    // Keka's API only gives the last three months of attendance.
    const floor = new Date(); floor.setUTCDate(1); floor.setUTCMonth(floor.getUTCMonth() - 3);
    const aFrom = opts.from > floor.toISOString().slice(0, 10) ? opts.from : floor.toISOString().slice(0, 10);
    if (aFrom > opts.from) problems.push(`Attendance before ${aFrom} is not available from Keka's API (it only gives the last three months).`);
    for (const [a, b] of aFrom <= opts.to ? windows(aFrom, opts.to, 10) : []) {
      for (const d of await kekaAll<Row>(`time/attendance?from=${a}&to=${b}`)) {
        const emp = empByKeka.get(d.employeeIdentifier);
        const date = day(d.attendanceDate);
        if (!emp || !date) { c("attendance").skipped++; continue; }
        // A WFH request fills in the whole shift ahead of time: a time still in the future hasn't happened yet.
        const now = Date.now();
        const notYet = (p: Row | undefined) => !!p?.timestamp && wfhRequest(p) && new Date(p.timestamp).getTime() > now;
        const inAt = notYet(d.firstInOfTheDay) ? null : d.firstInOfTheDay?.timestamp ?? null;
        const outAt = notYet(d.lastOutOfTheDay) ? null : d.lastOutOfTheDay?.timestamp ?? null;
        const status = inAt ? "present" : d.dayType === 2 ? "weekend" : d.dayType === 1 ? "holiday" : d.leaveDayStatuses?.length || onLeave.has(`${emp}:${date}`) ? "on_leave" : "absent";
        rows.push({
          workspace_id: workspaceId, keka_id: d.id ?? `${d.employeeIdentifier}:${date}`, employee_id: emp, date,
          check_in: inAt, check_out: outAt, status, source: "import", is_auto_generated: false,
          check_in_source: inAt ? "keka" : null, check_out_source: outAt ? "keka" : null,
          check_in_location: inAt ? kekaPlace(d.firstInOfTheDay) : null, check_out_location: outAt ? kekaPlace(d.lastOutOfTheDay) : null,
          work_minutes: !outAt ? null : d.totalEffectiveHours ? Math.round(Number(d.totalEffectiveHours) * 60) : null,
          overtime_minutes: !outAt ? null : d.totalEffectiveOvertimeDuration ? Math.round(Number(d.totalEffectiveOvertimeDuration) * 60) : null,
        });
      }
    }
    const locked=await approvedDates(admin,workspaceId,"1900-01-01","9999-12-31");
    let allowed=rows.filter(r=>!locked(String(r.employee_id),String(r.date)));
    c("attendance").skipped+=rows.length-allowed.length;
    if (opts.refresh && allowed.length) {
      // Days already here: refresh the ones Keka made or that have no punch yet. Days punched in this app, or fixed by the CEO, stay as they are.
      const have = new Map<string, Row>();
      for (let i = 0; ; i += 1000) {
        const { data } = await admin.from("hr_attendance").select("id, employee_id, date, source, check_in, check_out, is_regularized, excused_at")
          .eq("workspace_id", workspaceId).gte("date", aFrom).lte("date", opts.to).order("id").range(i, i + 999);
        for (const r of data ?? []) have.set(`${r.employee_id}:${r.date}`, r);
        if ((data?.length ?? 0) < 1000) break;
      }
      const fresh: Row[] = [];
      for (const r of allowed) {
        const h = have.get(`${r.employee_id}:${r.date}`);
        if (!h) { fresh.push(r); continue; }
        const kekaDay = h.source === "import" || (!h.check_in && !h.check_out);
        if (!kekaDay || h.is_regularized || h.excused_at) { c("attendance").skipped++; continue; }
        const same = h.check_in === r.check_in && h.check_out === r.check_out && h.source === "import";
        if (same && !r.check_in_location) { c("attendance").skipped++; continue; }
        // keka_id stays as it was: it is unique and Keka can return a new id for the same day.
        const { keka_id: _k, workspace_id: _w, employee_id: _e, date: _d, ...patch } = r;
        void _k; void _w; void _e; void _d;
        const { error } = await admin.from("hr_attendance").update(patch).eq("id", h.id);
        if (error) problems.push(`attendance ${r.date}: ${error.message}`); else c("attendance").updated++;
      }
      allowed = fresh;
    }
    for (let i = 0; i < allowed.length; i += 300) {
      const { data, error } = await admin.from("hr_attendance").upsert(allowed.slice(i, i + 300), { onConflict: "employee_id,date", ignoreDuplicates: true }).select("id");
      if (error) { problems.push(`attendance: ${error.message}`); continue; }
      c("attendance").added += data?.length ?? 0;
      c("attendance").skipped += rows.slice(i, i + 300).length - (data?.length ?? 0);
    }
  }

  // ── Education, past jobs and exit records ── added once; never touches rows people typed in.
  if (want("history")) {
    const ids = [...empByKeka.values()];
    const has = async (table: string) => {
      const set = new Set<string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await admin.from(table).select("employee_id").in("employee_id", ids.slice(i, i + 200));
        (data ?? []).forEach((r) => set.add(r.employee_id));
      }
      return set;
    };
    const [eduHas, workHas, exitHas] = await Promise.all([has("hr_employee_education"), has("hr_employee_work_history"), has("hr_exits")]);
    const edu: Row[] = [], work: Row[] = [], exits: Row[] = [];
    const yr = (v: unknown) => (day(v) ? Number(day(v)!.slice(0, 4)) : null);
    for (const p of kekaPeople) {
      const emp = empByKeka.get(p.id);
      if (!emp) continue;
      if (!eduHas.has(emp)) for (const d of p.educationDetails ?? [])
        edu.push({ workspace_id: workspaceId, employee_id: emp, qualification: str(d.degree) ?? "Not given", institution: str(d.university) ?? "Not given", field_of_study: str(d.branch), start_year: yr(d.yearOfJoining), end_year: yr(d.yearOfCompletion), grade: d.cgpa != null ? String(d.cgpa) : null });
      if (!workHas.has(emp)) for (const d of p.experienceDetails ?? [])
        work.push({ workspace_id: workspaceId, employee_id: emp, company_name: str(d.companyName) ?? "Not given", designation: str(d.jobTitle) ?? "Not given", start_date: day(d.dateOfJoining), end_date: day(d.dateOfRelieving), is_current: false, responsibilities: str(d.description) });
      if (p.employmentStatus !== 0 && day(p.exitDate) && !exitHas.has(emp))
        exits.push({ workspace_id: workspaceId, employee_id: emp, exit_type: EXIT[p.exitType] ?? null, resignation_date: day(p.resignationSubmittedDate), last_working_day: day(p.exitDate), reason: str(p.exitReason), status: "completed" });
    }
    for (const [table, rows, label] of [["hr_employee_education", edu, "education"], ["hr_employee_work_history", work, "past_jobs"], ["hr_exits", exits, "exits"]] as const) {
      c(label);
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await admin.from(table).insert(rows.slice(i, i + 200));
        if (error) problems.push(`${label}: ${error.message}`); else c(label).added += rows.slice(i, i + 200).length;
      }
    }
  }

  // ── Salaries: current CTC and basic on each person ──
  if (want("salaries")) {
    for (const s of await kekaAll<Row>("payroll/salaries")) {
      const emp = empByKeka.get(s.employee?.id ?? s.employeeIdentifier ?? "");
      if (!emp) { c("salaries").skipped++; continue; }
      const basic = (s.earnings ?? []).find((e: Row) => /^basic/i.test(e.title ?? e.name ?? ""));
      const { error } = await admin.from("hr_employees").update({ salary_ctc: Number(s.ctc) || null, salary_basic: basic ? Number(basic.amount) || null : null }).eq("id", emp);
      if (error) problems.push(`salary: ${error.message}`); else c("salaries").updated++;
    }
  }

  // ── Bank details, UAN and PAN ── only fills what Keka has; never blanks a value.
  if (want("bank")) {
    const fill = async (emp: string, v: Row) => {
      const row = Object.fromEntries(Object.entries(v).filter(([, x]) => x != null && x !== ""));
      if (!Object.keys(row).length) { c("bank").skipped++; return; }
      const { error } = await admin.from("hr_employees").update(row).eq("id", emp);
      if (error) problems.push(`bank: ${error.message}`); else c("bank").updated++;
    };
    const panOf = new Map<string, string>();
    for (const f of await kekaAll<Row>("payroll/employees/financialdetails")) {
      const emp = empByKeka.get(f.employeeId);
      if (!emp) { c("bank").skipped++; continue; }
      await fill(emp, {
        bank_name: str(f.bankDetails?.name), bank_account_number: str(f.bankDetails?.accountNumber), bank_ifsc: str(f.bankDetails?.ifscCode),
        uan_number: str(f.pfAccountInformation?.universalAccountNumber),
      });
    }
    // PAN lives on the PAN Card document in Keka.
    for (const [kekaId, emp] of empByKeka) {
      const docs = await kekaAll<Row>(`hris/employees/${kekaId}/documents`).catch(() => [] as Row[]);
      for (const d of docs) for (const a of d.attributes ?? []) {
        const v = str(a.value);
        if (v && /permanent account number|^pan/i.test(String(a.title ?? ""))) panOf.set(emp, v.toUpperCase());
      }
    }
    for (const [emp, pan] of panOf) {
      const { error } = await admin.from("hr_employees").update({ pan_number: pan }).eq("id", emp);
      if (error) problems.push(`pan: ${error.message}`); else c("pan").updated++;
    }
  }

  // ── Past payslips: one per person per processed Keka pay cycle ──
  if (want("payslips")) {
    const groups = await kekaAll<Row>("payroll/paygroups");
    const STATUS: Record<number, string> = { 8: "paid", 0: "on_hold", 3: "pending_settlement" };
    const pick = (list: Row[], re: RegExp) => (list ?? []).filter((x) => re.test(String(x.componentTitle ?? x.title ?? ""))).reduce((t, x) => t + Number(x.amount || 0), 0);
    // Payslips made in the app are never replaced.
    const { data: own } = await admin.from("hr_payslips").select("employee_id, month, year").eq("workspace_id", workspaceId).neq("source", "keka");
    const ownKey = new Set((own ?? []).map((r) => `${r.employee_id}:${r.month}:${r.year}`));
    for (const g of groups) {
      const cycles = await kekaAll<Row>(`payroll/paygroups/${g.identifier ?? g.id}/paycycles`);
      const registers = new Map<string, Row[]>();
      for (const cy of cycles) if (cy.runStatus === 1) registers.set(cy.identifier, await kekaAll<Row>(`payroll/paygroups/${g.identifier ?? g.id}/paycycles/${cy.identifier}/payregister`));
      // A first salary paid late is only listed in a later cycle, with its own month on the row.
      const paid = (r: Row) => Number(r.grossAmount || 0) > 0 || Number(r.netAmount || 0) > 0;
      const ofMonth = (cy: Row, month: number, year: number) => {
        const own = (registers.get(cy.identifier) ?? []).filter((r) => Number(r.cycleMonth) === month && Number(r.cycleYear) === year);
        const there = new Set(own.filter(paid).map((r) => r.identifier));
        const late: Row[] = [];
        for (const [id, rows] of registers) {
          if (id === cy.identifier) continue;
          const extra = rows.filter((r) => Number(r.cycleMonth) === month && Number(r.cycleYear) === year && paid(r) && !there.has(r.identifier));
          extra.forEach((r) => there.add(r.identifier));
          late.push(...extra);
        }
        return [...own, ...late];
      };
      for (const cy of cycles) {
        if (cy.runStatus !== 1) { c("payslips").skipped++; continue; } // not processed in Keka yet
        // The cycle's own dates decide the month: "Jul" runs 26 Jun to 25 Jul.
        const end = new Date(String(cy.endDate)), start = new Date(String(cy.startDate));
        if (isNaN(end.getTime()) || isNaN(start.getTime())) { c("payslips").skipped++; continue; }
        const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const month = end.getMonth() + 1, year = end.getFullYear(), from = iso(start), to = iso(end);
        // The register also lists people paid in older cycles (their own month is on the row), so keep only this cycle's,
        // and add up a person's rows when Keka paid them twice (arrears, extra payouts).
        const merged = new Map<string, Row>();
        for (const r of ofMonth(cy, month, year)) {
          const had = merged.get(r.identifier);
          if (!had) { merged.set(r.identifier, { ...r }); continue; }
          for (const k of ["grossAmount", "netAmount", "totalDeductions"]) had[k] = Number(had[k] || 0) + Number(r[k] || 0);
          for (const k of ["lossOfPayDays", "noOfPayDays", "cyclePayDays"]) had[k] = Math.max(Number(had[k] || 0), Number(r[k] || 0));
          for (const k of ["earnings", "deductions", "contributions", "reimbursements"]) had[k] = [...(had[k] ?? []), ...(r[k] ?? [])];
          if (r.status === 8) had.status = 8;
        }
        const reg = [...merged.values()];
        const slips: Row[] = [];
        for (const r of reg) {
          const emp = empByKeka.get(r.identifier);
          const gross = Number(r.grossAmount || 0), net = Number(r.netAmount || 0);
          if (!emp || (gross <= 0 && net <= 0) || ownKey.has(`${emp}:${month}:${year}`)) { c("payslips").skipped++; continue; }
          const basic = pick(r.earnings, /basic/i), hra = pick(r.earnings, /hra|house rent/i), special = pick(r.earnings, /special/i);
          const pf = pick(r.deductions, /\bpf\b|provident/i), pt = pick(r.deductions, /professional|\bpt\b/i), tds = pick(r.deductions, /tds|income tax/i);
          const ded = Number(r.totalDeductions || 0);
          slips.push({
            workspace_id: workspaceId, employee_id: emp, month, year, source: "keka", keka_id: `${cy.identifier}:${r.identifier}`,
            period_from: from, period_to: to,
            days_in_month: Math.round(Number(r.cyclePayDays || 0)) || null, days_worked: Number(r.noOfPayDays ?? 0), days_lop: Number(r.lossOfPayDays ?? 0),
            basic_salary: basic, hra, special_allowance: special, other_earnings: Math.max(0, gross - basic - hra - special), gross_salary: gross,
            pf_employee: pf, pf_employer: pick(r.contributions, /\bpf\b|provident/i), esi_employee: pick(r.deductions, /esi/i), professional_tax: pt, income_tax_tds: tds,
            other_deductions: Math.max(0, ded - pf - pt - tds), total_deductions: ded, net_salary: net,
            status: STATUS[r.status] ?? "paid",
            components: { earnings: r.earnings ?? [], deductions: r.deductions ?? [], contributions: r.contributions ?? [], reimbursements: r.reimbursements ?? [], status: str(r.statusDescription) },
          });
          if (!(r.panNumber == null) && str(r.panNumber)) await admin.from("hr_employees").update({ pan_number: String(r.panNumber).toUpperCase() }).eq("id", emp).is("pan_number", null);
        }
        if (!slips.length) continue;
        const run = { workspace_id: workspaceId, month, year, status: "approved", source: "keka", keka_id: cy.identifier, period_from: from, period_to: to,
          employee_count: slips.length, total_gross: slips.reduce((t, x) => t + x.gross_salary, 0), total_deductions: slips.reduce((t, x) => t + x.total_deductions, 0),
          total_net: slips.reduce((t, x) => t + x.net_salary, 0), processed_at: to ? `${to}T12:00:00Z` : null };
        const { data: had } = await admin.from("hr_payroll_runs").select("id, source").eq("workspace_id", workspaceId).eq("month", month).eq("year", year).maybeSingle();
        if (had && had.source !== "keka") { problems.push(`Payroll ${month}/${year} already exists in the app, so Keka's run was not added (payslips still were).`); }
        const { data: saved, error } = had
          ? (had.source === "keka" ? await admin.from("hr_payroll_runs").update(run).eq("id", had.id).select("id").single() : { data: had, error: null })
          : await admin.from("hr_payroll_runs").insert(run).select("id").single();
        if (error || !saved) { problems.push(`payroll ${month}/${year}: ${error?.message}`); continue; }
        c("payroll_runs")[had ? "updated" : "added"]++;
        slips.forEach((x) => (x.payroll_run_id = saved.id));
        const { data: ex } = await admin.from("hr_payslips").select("employee_id").eq("workspace_id", workspaceId).eq("month", month).eq("year", year).eq("source", "keka");
        const exSet = new Set((ex ?? []).map((r) => r.employee_id));
        const { error: e2 } = await admin.from("hr_payslips").upsert(slips, { onConflict: "employee_id,month,year" });
        if (e2) { problems.push(`payslips ${month}/${year}: ${e2.message}`); continue; }
        slips.forEach((x) => c("payslips")[exSet.has(x.employee_id) ? "updated" : "added"]++);
      }
    }
  }

  // ── Expense claims: one row per expense line ──
  if (want("expenses")) {
    const cats = new Map((await kekaAll<Row>("expense/categories")).map((x) => [x.id, str(x.name)]));
    const rows: Row[] = [];
    for (const cl of await kekaAll<Row>("expense/claims")) {
      const emp = empByKeka.get(cl.employeeIdentifier);
      const status = cl.paymentStatus === 2 ? "paid" : cl.approvalStatus === 5 ? "approved" : cl.approvalStatus === 3 || cl.approvalStatus === 4 ? "rejected" : "pending";
      for (const x of cl.expenses ?? []) {
        const amount = parseFloat(String(x.amount ?? "").replace(/[^0-9.]/g, ""));
        if (!emp || !(amount > 0) || !day(x.date)) { c("expenses").skipped++; continue; }
        rows.push({
          workspace_id: workspaceId, keka_id: x.id, employee_id: emp, category: cats.get(x.expenseCategoryId) ?? null, amount,
          expense_date: day(x.date), description: [str(cl.title), str(x.title), str(x.comment)].filter(Boolean).join(" - ") || null,
          status, created_at: cl.submittedOn ?? undefined,
        });
      }
    }
    await put("hr_expense_claims", "", rows, "expenses");
  }

  return { counts, problems: problems.slice(0, 50) };
}
