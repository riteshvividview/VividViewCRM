import { isPlainEdit } from "@/lib/hrms/attendance-edit";
import type { SupabaseClient } from "@supabase/supabase-js";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { NO_TIMINGS } from "@/lib/hrms/people";
import { getActiveShifts, isDayOff, istToday, timeToMinutes, tsToISTMinutes, type Shift } from "./helpers";

/**
 * One line per person per day, for the team calendar, the 30-day log and the day map.
 * Reads only. Status here is for screens: payroll keeps its own rules.
 */

export type DayKind =
  | "present" | "late" | "half_day" | "wfh" | "paid_leave" | "unpaid_leave" | "half_leave"
  | "absent" | "weekend" | "holiday" | "not_in" | "upcoming" | "no_timings";

export interface Person { id: string; time_type?: string | null; department_id?: string | null; date_of_joining?: string | null; date_of_exit?: string | null }

type Loc = { latitude?: number | null; longitude?: number | null; address?: string | null; place?: string | null; request?: string | null } | null;

export interface DayLine {
  date: string;
  kind: DayKind;
  /** The raw attendance status, if there is a row. */
  status: string | null;
  record_id: string | null;
  check_in: string | null; check_out: string | null;
  check_in_source: string | null; check_out_source: string | null; source: string | null;
  check_in_location: Loc; check_out_location: Loc;
  work_minutes: number | null;
  /** Minutes after the shift start (plus grace) the person came in. */
  late_by: number;
  shift: { code: string | null; start: string | null; end: string | null } | null;
  leave: { name: string; paid: boolean; half: boolean } | null;
  holiday: string | null;
  work_mode: string | null;
  /** Keka sent a work-from-home request, not real punches. */
  wfh_request: boolean;
  staff_reason: string | null; excused: boolean; regularized: boolean;
  /** Location checks saved that day (from our app), and how many failed. */
  pings: number; ping_errors: number;
  /** There is something to show on a map or as an address. */
  has_place: boolean;
  /** Real map points: GPS punches from our app or location checks. */
  has_map: boolean;
}

const hasGps = (l: Loc) => typeof l?.latitude === "number" && typeof l?.longitude === "number";

export function datesFrom(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(from + "T00:00:00Z"), end = new Date(to + "T00:00:00Z");
  while (d <= end && out.length < 400) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

/** IST day [start, end) as UTC ISO strings. */
export const istDayRange = (date: string) => {
  const start = new Date(date + "T00:00:00+05:30");
  return [start.toISOString(), new Date(start.getTime() + 86_400_000).toISOString()] as const;
};

async function pages<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data } = await q(i, i + 999);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) break;
  }
  return out;
}

export async function buildDays(db: SupabaseClient, ws: string, people: Person[], from: string, to: string): Promise<Map<string, DayLine[]>> {
  const ids = people.map((p) => p.id);
  const result = new Map<string, DayLine[]>();
  if (!ids.length) return result;
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
  const [rangeStart] = istDayRange(from), [, rangeEnd] = istDayRange(to);

  const [att, leaves, holidays, shifts, assigned, pings] = await Promise.all([
    Promise.all(chunks.map((c) => pages((a, b) => db.from("hr_attendance")
      .select("id, employee_id, date, status, check_in, check_out, source, check_in_source, check_out_source, check_in_location, check_out_location, work_minutes, work_mode, staff_reason, excused_at, is_regularized, regularization_reason")
      .eq("workspace_id", ws).in("employee_id", c).gte("date", from).lte("date", to).order("id").range(a, b)))).then((r) => r.flat()),
    Promise.all(chunks.map((c) => pages((a, b) => db.from("hr_leave_applications")
      .select("employee_id, from_date, to_date, is_half_day, unpaid_dates, hr_leave_types(name, is_paid)")
      .eq("workspace_id", ws).in("employee_id", c).eq("status", "approved").or(REAL_LEAVE).lte("from_date", to).gte("to_date", from).order("id").range(a, b)))).then((r) => r.flat()),
    db.from("hr_holidays").select("date, name, department_ids").eq("workspace_id", ws).neq("holiday_type", "optional").gte("date", from).lte("date", to),
    getActiveShifts(db, ws),
    Promise.all(chunks.map((c) => db.from("hr_shift_assignments").select("employee_id, effective_from, effective_to, hr_shifts(*)")
      .eq("workspace_id", ws).in("employee_id", c).lte("effective_from", to).or(`effective_to.is.null,effective_to.gte.${from}`)))
      .then((r) => r.flatMap((x) => x.data ?? [])),
    Promise.all(chunks.map((c) => pages((a, b) => db.from("hr_location_pings").select("employee_id, at, error")
      .eq("workspace_id", ws).in("employee_id", c).gte("at", rangeStart).lt("at", rangeEnd).order("at").range(a, b)))).then((r) => r.flat()),
  ]);

  const fallback = shifts.find((s) => s.is_default) ?? shifts[0] ?? null;
  const attBy = new Map(att.map((r) => [`${r.employee_id}:${r.date}`, r]));
  const pingBy = new Map<string, { n: number; e: number }>();
  for (const p of pings as { employee_id: string; at: string; error: string | null }[]) {
    const k = `${p.employee_id}:${new Date(p.at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}`;
    const v = pingBy.get(k) ?? { n: 0, e: 0 };
    v.n++; if (p.error) v.e++;
    pingBy.set(k, v);
  }
  const today = istToday();
  const days = datesFrom(from, to);

  for (const person of people) {
    const mine = assigned.filter((a) => a.employee_id === person.id)
      .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)));
    const shiftOn = (d: string): Shift | null =>
      (mine.find((a) => a.effective_from <= d && (!a.effective_to || a.effective_to >= d))?.hr_shifts as unknown as Shift) ?? fallback;
    const myLeaves = leaves.filter((l) => l.employee_id === person.id);
    const lines: DayLine[] = [];
    for (const date of days) {
      if ((person.date_of_joining && date < person.date_of_joining) || (person.date_of_exit && date > person.date_of_exit)) continue;
      const a = attBy.get(`${person.id}:${date}`);
      const shift = shiftOn(date);
      const hol = (holidays.data ?? []).find((h) => h.date === date && (!h.department_ids?.length || (!!person.department_id && h.department_ids.includes(person.department_id))));
      const l = myLeaves.find((x) => x.from_date <= date && x.to_date >= date);
      const lt = l?.hr_leave_types as unknown as { name?: string; is_paid?: boolean } | null;
      const leave = l ? { name: lt?.name ?? "Leave", paid: lt?.is_paid !== false && !(l.unpaid_dates ?? []).includes(date), half: !!l.is_half_day } : null;
      const inLoc = (a?.check_in_location ?? null) as Loc, outLoc = (a?.check_out_location ?? null) as Loc;
      const wfhRequest = inLoc?.request === "wfh" || outLoc?.request === "wfh";
      const worked = !!a?.check_in;

      let late_by = 0;
      if (a?.check_in && shift?.start_time && !wfhRequest) {
        const m = tsToISTMinutes(a.check_in) - timeToMinutes(shift.start_time);
        late_by = m > (shift.grace_period_minutes ?? 0) ? m : 0;
      }

      let kind: DayKind;
      const off = isDayOff(shift, date);
      if (person.time_type === NO_TIMINGS && !worked) kind = "no_timings";
      else if (leave && !leave.half && !worked) kind = leave.paid ? "paid_leave" : "unpaid_leave";
      else if (worked && (wfhRequest || a?.work_mode === "work_from_home")) kind = "wfh";
      else if (worked && (a?.status === "half_day" || leave?.half)) kind = leave?.half ? "half_leave" : "half_day";
      else if (worked) kind = a?.status === "late" || late_by > 0 ? "late" : "present";
      else if (a?.status === "on_leave") kind = "paid_leave";
      else if (hol || a?.status === "holiday") kind = "holiday";
      else if (off || a?.status === "weekend") kind = "weekend";
      else if (leave?.half) kind = "half_leave";
      else if (date > today) kind = "upcoming";
      else if (date === today) kind = "not_in";
      else kind = "absent";

      const pc = pingBy.get(`${person.id}:${date}`) ?? { n: 0, e: 0 };
      lines.push({
        date, kind, status: a?.status ?? null, record_id: a?.id ?? null,
        check_in: a?.check_in ?? null, check_out: a?.check_out ?? null,
        check_in_source: a?.check_in_source ?? null, check_out_source: a?.check_out_source ?? null, source: a?.source ?? null,
        check_in_location: inLoc, check_out_location: outLoc,
        work_minutes: a?.work_minutes ?? null, late_by,
        shift: shift ? { code: shift.code ?? null, start: shift.start_time ?? null, end: shift.end_time ?? null } : null,
        leave, holiday: hol?.name ?? null, work_mode: a?.work_mode ?? null, wfh_request: wfhRequest,
        staff_reason: a?.staff_reason ?? null, excused: !!a?.excused_at, regularized: !!a?.is_regularized && !isPlainEdit(a?.regularization_reason),
        pings: pc.n, ping_errors: pc.e,
        has_map: hasGps(inLoc) || hasGps(outLoc) || pc.n > 0,
        has_place: hasGps(inLoc) || hasGps(outLoc) || pc.n > 0 || !!(inLoc?.address || outLoc?.address),
      });
    }
    result.set(person.id, lines);
  }
  return result;
}
