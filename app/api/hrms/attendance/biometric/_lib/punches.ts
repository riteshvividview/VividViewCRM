import { pingHrms } from "../../_lib/live";
import {approvedDates} from "../../_lib/payroll-lock";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cycleOf, nextDay } from "@/lib/hrms/cycle";
import { getCycleRules, istDateTimeToISO } from "../../_lib/helpers";
import { MAX_PROCESS_DAYS, runAttendanceProcessing } from "../../_lib/automation";
import { sendClockInNotice } from "../../_lib/notices";

export interface Punch { pin: string; date: string; time: string }

/** A second scan within this time is the same arrival, not a clock-out. */
const SAME_SCAN_MS = 10 * 60000;

/** Scanner IDs are compared as numbers: "007" on the device is "7" on the profile. */
export const cleanPin = (pin: unknown) => String(pin ?? "").trim().replace(/^0+(?=\d)/, "");

/** Reads a ZKTeco attendance log (attlog.dat): ID, date and time, then columns we don't need, one scan per line. */
export function parseAttLog(text: string): { punches: Punch[]; unreadable: number } {
  const punches: Punch[] = [];
  let unreadable = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*(\w+)[\t ,]+(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2})/.exec(line);
    const date = m ? `${m[2]}-${m[3]}-${m[4]}` : "";
    if (!m || new Date(`${date}T00:00:00Z`).toString() === "Invalid Date" || Number(m[5]) > 23 || Number(m[6]) > 59) { unreadable++; continue; }
    punches.push({ pin: cleanPin(m[1]), date, time: `${m[5]}:${m[6]}` });
  }
  return { punches, unreadable };
}

export interface IngestResult {
  scans: number; new_scans: number; days: number; skipped_days: number; skipped_approved_payroll: number; protected_dates:string[];
  /** Scanner IDs that belong to nobody in HRMS yet. */
  unknown: { pin: string; scans: number }[];
}

/**
 * Saves scans and turns them into attendance: the first scan of a day is the clock-in, the
 * last one the clock-out. A day that was also clocked in the app keeps the earlier in and the
 * later out. Corrected days and closed cycles are left alone. Safe to run twice.
 */
export async function ingestPunches(admin: SupabaseClient, workspaceId: string, deviceId: string, punches: Punch[], userId: string): Promise<IngestResult> {
  const at = (p: Punch) => istDateTimeToISO(p.date, p.time);
  const unique = [...new Map(punches.map((p) => [`${p.pin}|${p.date}|${p.time}`, p])).values()];
  let fresh = 0;
  for (let i = 0; i < unique.length; i += 500) {
    const { data, error } = await admin.from("hr_biometric_punches")
      .upsert(unique.slice(i, i + 500).map((p) => ({ workspace_id: workspaceId, device_id: deviceId, pin: p.pin, punched_at: at(p) })), { onConflict: "device_id,pin,punched_at", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(error.message);
    fresh += data?.length ?? 0;
  }

  const [{ data: emps }, { data: closures }, rules] = await Promise.all([
    admin.from("hr_employees").select("id, attendance_number").eq("workspace_id", workspaceId).not("attendance_number", "is", null),
    admin.from("hr_attendance_monthly_closures").select("year, month").eq("workspace_id", workspaceId).eq("status", "closed"),
    getCycleRules(admin, workspaceId),
  ]);
  const empOf = new Map((emps ?? []).map((e) => [cleanPin(e.attendance_number), e.id as string]));
  const closed = new Set((closures ?? []).map((c) => `${c.year}-${c.month}`));

  const unknown = new Map<string, number>();
  const days = new Map<string, { emp: string; date: string; times: string[] }>();
  for (const p of unique) {
    const emp = empOf.get(p.pin);
    if (!emp) { unknown.set(p.pin, (unknown.get(p.pin) ?? 0) + 1); continue; }
    const key = `${emp}|${p.date}`;
    const day = days.get(key) ?? { emp, date: p.date, times: [] };
    day.times.push(at(p));
    days.set(key, day);
  }

  const list = [...days.values()];
  const dates=list.map(d=>d.date).sort();
  const locked=dates.length?await approvedDates(admin,workspaceId,dates[0],dates[dates.length-1]):()=>false;
  const protectedDates=new Set<string>();
  let payrollSkipped=0;
  const had = new Map<string, { check_in: string | null; check_out: string | null; is_regularized: boolean | null; source: string | null; check_in_source?: string | null; check_out_source?: string | null }>();
  for (const emp of new Set(list.map((d) => d.emp))) {
    const mine = list.filter((d) => d.emp === emp).map((d) => d.date);
    for (let i = 0; i < mine.length; i += 200) {
      const { data,error } = await admin.from("hr_attendance").select("date, check_in, check_out, is_regularized, source, check_in_source, check_out_source").eq("employee_id", emp).in("date", mine.slice(i, i + 200));
      if(error)throw new Error("Could not verify attendance corrections");
      for (const r of data ?? []) had.set(`${emp}|${r.date}`, r);
    }
  }

  const rows: Record<string, unknown>[] = [];
  const ranges = new Map<string, { min: string; max: string }>();
  let skipped = 0;
  for (const d of list) {
    if(locked(d.emp,d.date)){protectedDates.add(d.date);skipped++;payrollSkipped++;continue;}
    const old = had.get(`${d.emp}|${d.date}`);
    const c = cycleOf(d.date, rules.startDay);
    if (old?.is_regularized || closed.has(`${c.year}-${c.month}`)) { skipped++; continue; }
    const times = [...d.times, old?.check_in, old?.check_out].filter((t): t is string => !!t).map((t) => new Date(t).getTime());
    const first = Math.min(...times), last = Math.max(...times);
    // Which device gave the first and the last time of the day: a scan, or an earlier clock-in from the app.
    const scans = d.times.map((t) => new Date(t).getTime());
    const inSource = scans.includes(first) ? "scanner" : old?.check_in_source ?? "scanner";
    const outSource = scans.includes(last) ? "scanner" : old?.check_out_source ?? old?.check_in_source ?? "scanner";
    const hasOut = last - first > SAME_SCAN_MS;
    rows.push({
      workspace_id: workspaceId, employee_id: d.emp, date: d.date, status: "present", // worked out below from the shift
      check_in: new Date(first).toISOString(), check_out: hasOut ? new Date(last).toISOString() : null,
      check_in_source: inSource, check_out_source: hasOut ? outSource : null,
      source: old?.check_in ? old.source ?? "biometric" : "biometric", is_auto_generated: false, updated_at: new Date().toISOString(),
    });
    const r = ranges.get(d.emp) ?? { min: d.date, max: d.date };
    ranges.set(d.emp, { min: d.date < r.min ? d.date : r.min, max: d.date > r.max ? d.date : r.max });
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from("hr_attendance").upsert(rows.slice(i, i + 500), { onConflict: "employee_id,date" });
    if (error) throw new Error(error.message);
  }
  // Today's first scan: tell the person they are clocked in (once a day).
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const todays = rows.filter((r) => r.date === today).map((r) => r.employee_id as string);
  if (todays.length) {
    const { data: fresh } = await admin.from("hr_attendance").select("id").eq("date", today).in("employee_id", todays).is("in_notified_at", null).not("check_in", "is", null);
    for (const f of fresh ?? []) await sendClockInNotice(admin, workspaceId, f.id).catch(() => {});
  }
  for (const [emp, r] of ranges) {
    for (let from = r.min; from <= r.max; from = nextDay(from, MAX_PROCESS_DAYS)) {
      const end = nextDay(from, MAX_PROCESS_DAYS - 1);
      await runAttendanceProcessing(admin, workspaceId, from, end < r.max ? end : r.max, userId, emp, true);
    }
  }
  // Scanner punches: open screens refresh live.
  if (rows.length) await pingHrms(workspaceId);
  return {
    scans: unique.length, new_scans: fresh, days: rows.length, skipped_days: skipped, skipped_approved_payroll:payrollSkipped,protected_dates:[...protectedDates].sort(),
    unknown: [...unknown].map(([pin, scans]) => ({ pin, scans })).sort((a, b) => a.pin.localeCompare(b.pin, "en", { numeric: true })),
  };
}
