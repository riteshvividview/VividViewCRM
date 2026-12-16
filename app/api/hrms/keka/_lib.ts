import type { SupabaseClient } from "@supabase/supabase-js";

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

export const PARTS = ["departments", "employees", "leave_types", "balances", "holidays", "leaves", "attendance"] as const;
export type Part = (typeof PARTS)[number];

export interface ImportOptions {
  parts: Part[];
  includeFormer: boolean;
  from: string;
  to: string;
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
  async function put(table: string, key: string, rows: Row[], label: string) {
    if (!rows.length) return [] as Row[];
    const ids = rows.map((r) => r.keka_id);
    const had: Row[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await admin.from(table).select("id, keka_id").eq("workspace_id", workspaceId).in("keka_id", ids.slice(i, i + 200));
      had.push(...(data ?? []));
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
  if (want("employees")) kekaPeople = await kekaAll<Row>("hris/employees");

  if (want("employees")) {
    // Match people already in the app: keka_id, then login email, then employee code.
    const { data: ours } = await admin.from("hr_employees").select("id, user_id, keka_id, employee_code, work_email").eq("workspace_id", workspaceId);
    const { data: profiles } = await admin.from("profiles").select("user_id").eq("workspace_id", workspaceId);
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

    const first: Row[] = [];
    for (const p of kekaPeople) {
      const working = p.employmentStatus === 0;
      if (!working && !opts.includeFormer) { c("employees").skipped++; continue; }
      const email = str(p.email)?.toLowerCase() ?? null;
      const userId = email ? emailToUser.get(email) ?? null : null;
      const match = byKeka.get(p.id) ?? (userId ? byUser.get(userId) : undefined) ?? (email ? byEmail.get(email) : undefined) ?? byCode.get(String(p.employeeNumber ?? "").toLowerCase());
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
      };
      if (match) {
        row.id = match.id;
        row.employee_code = match.employee_code;
        if (!match.user_id && userId) row.user_id = userId;
      } else {
        row.user_id = userId && !byUser.has(userId) ? userId : null;
        row.employee_code = str(p.employeeNumber) ?? `KEKA-${String(p.id).slice(0, 8)}`;
        if (byCode.has(row.employee_code.toLowerCase())) row.employee_code = `${row.employee_code}-K`;
      }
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
      (await put("hr_leave_types", "name", rows, "leave_types")).forEach((s) => { typeByKeka.set(s.keka_id, s.id); typeByName.set(String(s.name).toLowerCase(), s.id); });
    } else {
      const { data } = await admin.from("hr_leave_types").select("id, keka_id, name").eq("workspace_id", workspaceId);
      (data ?? []).forEach((t) => { if (t.keka_id) typeByKeka.set(t.keka_id, t.id); typeByName.set(String(t.name).toLowerCase(), t.id); });
    }
  }

  // ── Leave balances (this year) ──
  if (want("balances")) {
    const year = new Date().getFullYear();
    const rows: Row[] = [];
    for (const p of await kekaAll<Row>("time/leavebalance")) {
      const emp = empByKeka.get(p.employeeIdentifier);
      if (!emp) continue;
      for (const b of p.leaveBalance ?? []) {
        const type = typeByKeka.get(b.leaveTypeId) ?? typeByName.get(String(b.leaveTypeName ?? "").toLowerCase());
        if (!type) { c("balances").skipped++; continue; }
        rows.push({ workspace_id: workspaceId, employee_id: emp, leave_type_id: type, year, total_days: Number(b.accruedAmount ?? b.annualQuota ?? 0), used_days: Number(b.consumedAmount ?? 0) });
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
    const years = [...new Set([opts.from.slice(0, 4), opts.to.slice(0, 4)])];
    const rows: Row[] = [];
    for (const cal of cals) for (const y of years) {
      const list = await kekaAll<Row>(`time/holidayscalendar/${cal.id}/holidays?calendarYear=${y}`);
      for (const h of list) if (day(h.date)) rows.push({ workspace_id: workspaceId, keka_id: h.id, name: str(h.name) ?? "Holiday", date: day(h.date), holiday_type: h.isFloater ? "optional" : "company" });
    }
    await put("hr_holidays", "", rows, "holidays");
  }

  // ── Leave history ──
  if (want("leaves")) {
    const status: Record<number, string> = { 0: "pending", 1: "approved", 2: "rejected", 3: "cancelled" };
    const rows: Row[] = [];
    for (const [a, b] of windows(opts.from, opts.to, 31)) {
      for (const l of await kekaAll<Row>(`time/leaverequests?from=${a}&to=${b}`)) {
        const emp = empByKeka.get(l.employeeIdentifier);
        const sel = (l.selection ?? [])[0];
        const type = typeByKeka.get(sel?.leaveTypeIdentifier);
        const from = day(l.fromDate), to = day(l.toDate);
        if (!emp || !type || !from || !to) { c("leaves").skipped++; continue; }
        const days = (l.selection ?? []).reduce((s: number, x: Row) => s + Number(x.count ?? 0), 0) || 1;
        rows.push({
          workspace_id: workspaceId, keka_id: l.id, employee_id: emp, leave_type_id: type, from_date: from, to_date: to,
          days_count: days, is_half_day: days < 1, half_day_session: days < 1 ? (l.fromSession === 1 ? "second_half" : "first_half") : null,
          reason: str(l.note) ?? str(l.leaveReason), status: status[l.status] ?? "pending",
          rejection_reason: l.status === 2 ? str(l.cancelRejectReason) : null,
          cancel_reason: l.status === 3 ? str(l.cancelRejectReason) : null,
          created_at: l.requestedOn ?? undefined,
        });
      }
    }
    const unique = [...new Map(rows.map((r) => [r.keka_id, r])).values()];
    await put("hr_leave_applications", "", unique, "leaves");
  }

  // ── Attendance ── never replaces a day already in the app.
  if (want("attendance")) {
    const rows: Row[] = [];
    for (const [a, b] of windows(opts.from, opts.to, 31)) {
      for (const d of await kekaAll<Row>(`time/attendance?from=${a}&to=${b}`)) {
        const emp = empByKeka.get(d.employeeIdentifier);
        const date = day(d.attendanceDate);
        if (!emp || !date) { c("attendance").skipped++; continue; }
        const inAt = d.firstInOfTheDay?.timestamp ?? null, outAt = d.lastOutOfTheDay?.timestamp ?? null;
        const status = inAt ? "present" : d.dayType === 2 ? "weekend" : d.dayType === 1 ? "holiday" : d.leaveDayStatuses?.length ? "on_leave" : "absent";
        rows.push({
          workspace_id: workspaceId, keka_id: d.id ?? `${d.employeeIdentifier}:${date}`, employee_id: emp, date,
          check_in: inAt, check_out: outAt, status, source: "import", is_auto_generated: false,
          work_minutes: d.totalEffectiveHours ? Math.round(Number(d.totalEffectiveHours) * 60) : null,
          overtime_minutes: d.totalEffectiveOvertimeDuration ? Math.round(Number(d.totalEffectiveOvertimeDuration) * 60) : null,
        });
      }
    }
    for (let i = 0; i < rows.length; i += 300) {
      const { data, error } = await admin.from("hr_attendance").upsert(rows.slice(i, i + 300), { onConflict: "employee_id,date", ignoreDuplicates: true }).select("id");
      if (error) { problems.push(`attendance: ${error.message}`); continue; }
      c("attendance").added += data?.length ?? 0;
      c("attendance").skipped += rows.slice(i, i + 300).length - (data?.length ?? 0);
    }
  }

  return { counts, problems: problems.slice(0, 50) };
}
