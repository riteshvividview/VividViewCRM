import { pingHrms } from "@/app/api/hrms/attendance/_lib/live";
import { after } from "next/server";
import {
  adminClient,
  getAuthContext,
  isMonthClosed,
  istToday,
  isValidDateString,
  isoToISTTime,
  istDateTimeToISO,
  getActiveShift,
  computeCheckIn,
  computeCheckOut,
  timeToMinutes,
} from "../_lib/helpers";
import { payrollLock } from "../_lib/payroll-lock";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { nextDay } from "@/lib/hrms/cycle";

const fail = (error: string, status = 400) => Response.json({ error }, { status });
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
import { EDIT_PREFIX } from "@/lib/hrms/attendance-edit";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx || ctx.role !== "super_admin") return fail("Only a super admin can correct attendance", 403);
  after(() => pingHrms(ctx.workspaceId)); // open screens refresh live
  const body = await request.json().catch(() => null);
  const id = body?.employee_id,
    date = body?.date;
  if (
    typeof id !== "string" ||
    typeof date !== "string" ||
    !isValidDateString(date) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    date > istToday()
  )
    return fail("Select a valid attendance date");
  const db = adminClient(),
    ws = ctx.workspaceId;
  const { data: person, error: pe } = await db
    .from("hr_employees")
    .select("id,user_id,full_name,employee_code,date_of_joining,date_of_exit")
    .eq("workspace_id", ws)
    .eq("id", id)
    .maybeSingle();
  if (pe || !person) return fail("Employee unavailable", 404);
  if (ctx.employeeId === id || person.user_id === ctx.userId)
    return fail("Another super admin must correct your attendance", 403);
  const current =
    (!person.date_of_joining || date >= person.date_of_joining) &&
    (!person.date_of_exit || date <= person.date_of_exit);
  if (!current) {
    const { data: prior, error: historyError } = await db
      .from("hr_exits")
      .select("id")
      .eq("workspace_id", ws)
      .eq("employee_id", id)
      .eq("status", "completed")
      .not("next_joined_on", "is", null)
      .lte("employment_started_on", date)
      .gte("last_working_day", date)
      .limit(1);
    if (historyError) return fail("Cannot verify employment history", 503);
    if (!prior?.length) return fail("This date is outside the employee’s recorded service periods.", 409);
  }
  const [{ data: row, error }, { data: leaves, error: le }] = await Promise.all([
    db
      .from("hr_attendance")
      .select(
        "id,status,work_mode,check_in,check_out,work_minutes,total_break_minutes,late_minutes,early_leave_minutes,overtime_minutes,is_regularized,updated_at",
      )
      .eq("workspace_id", ws)
      .eq("employee_id", id)
      .eq("date", date)
      .maybeSingle(),
    db
      .from("hr_leave_applications")
      .select("id,is_half_day,hr_leave_types(name)")
      .eq("workspace_id", ws)
      .eq("employee_id", id)
      .eq("status", "approved")
      .or(REAL_LEAVE)
      .lte("from_date", date)
      .gte("to_date", date),
  ]);
  if (error || le) return fail("Could not verify attendance and leave", 503);
  // No row yet (never punched): the CEO can still enter times; a new row is created on save.
  const revision = JSON.stringify([row ?? null, leaves]);
  const start = row?.check_in ? isoToISTTime(row.check_in) : "",
    end = row?.check_out ? isoToISTTime(row.check_out) : "";
  const full = leaves.some((l) => !l.is_half_day);
  const overnight = !!(
    row?.check_out && new Date(Date.parse(row.check_out) + 19800000).toISOString().slice(0, 10) > date
  );
  if (body.action === "review")
    return Response.json({
      revision,
      name: person.full_name || person.employee_code,
      status: row?.status ?? "absent",
      mode: row?.work_mode || "office",
      start,
      end,
      overnight,
      full,
      leaves: leaves.map(
        (l) =>
          ((Array.isArray(l.hr_leave_types) ? l.hr_leave_types[0] : l.hr_leave_types)?.name || "Approved leave") +
          (l.is_half_day ? " (half day)" : " (full day)"),
      ),
    });
  // A correction needs a reason. A plain edit (fixing our own mistake) does not, and is not shown to staff as a correction.
  const asCorrection = body.as_correction !== false;
  if (body.action !== "correct" || (body.reason != null && typeof body.reason !== "string") || (body.reason ?? "").length > 500)
    return fail("Enter a correction reason");
  if (asCorrection && !(body.reason ?? "").trim()) return fail("Enter a correction reason");
  const note = (body.reason ?? "").trim();
  const reasonText = asCorrection ? note : EDIT_PREFIX + (note ? ": " + note : "");
  if (body.revision !== revision) return fail("Attendance or leave changed. Reopen this day.", 409);
  if (await isMonthClosed(db, ws, date)) return fail("Attendance cycle closed. Review with payroll.", 409);
  const { status, mode } = body;
  const idle = ["absent", "on_leave"].includes(status);
  if (!idle && !["present", "half_day", "late"].includes(status)) return fail("Choose a valid status");
  if (leaves.length > 1) return fail("Resolve overlapping leave approvals before correcting attendance.", 409);
  if (status === "on_leave" && !full) return fail("Full-day approved leave required");
  if (full && status !== "on_leave") return fail("Review the approved leave before recording work");
  if (!["office", "work_from_home"].includes(mode)) return fail("Choose work mode");
  if (
    !idle &&
    (typeof body.start !== "string" ||
      typeof body.end !== "string" ||
      (!body.start && !!body.end) ||
      (body.start && !time.test(body.start)) ||
      (body.end && !time.test(body.end)))
  )
    return fail("Enter the check-in time (check-out can be left blank)");
  if (!row && (idle || !body.start)) return fail("Enter the check-in time to record this day");
  const check_in =
    idle || !body.start ? null : row && start === body.start ? row.check_in : istDateTimeToISO(date, body.start);
  const check_out =
    idle || !body.end
      ? null
      : row && end === body.end && overnight === !!body.overnight
        ? row.check_out
        : istDateTimeToISO(body.overnight ? nextDay(date) : date, body.end);
  let work = 0,
    late = 0,
    early = 0,
    extra = 0,
    breaks = 0;
  let calculated: string | null = null;
  let shiftId: string | null = null;
  if (check_in && !check_out) {
    // Check-in only (they have not left yet, or the check-out is unknown).
    if (Date.parse(check_in) > Date.now()) return fail("The check-in time is in the future");
    const shift = await getActiveShift(db, ws, id, date);
    if (!shift) return fail("Assign a shift before correcting times");
    shiftId = shift.id;
    late = computeCheckIn(shift, timeToMinutes(body.start), date).late_minutes;
  }
  if (check_in && check_out) {
    const duration = (Date.parse(check_out) - Date.parse(check_in)) / 60000;
    if (duration <= 0 || duration > 1440 || Date.parse(check_out) > Date.now())
      return fail("Check the time range, including overnight checkout");
    const shift = await getActiveShift(db, ws, id, date);
    if (!shift) return fail("Assign a shift before correcting times");
    shiftId = shift.id;
    const { data: pauses, error: be } = row
      ? await db.from("hr_attendance_breaks").select("break_start,break_end").eq("workspace_id", ws).eq("attendance_id", row.id)
      : { data: [] as { break_start: string; break_end: string | null }[], error: null };
    if (
      be ||
      pauses.some(
        (b) =>
          !b.break_end ||
          Date.parse(b.break_start) < Date.parse(check_in) ||
          Date.parse(b.break_end) > Date.parse(check_out),
      )
    )
      return fail("Review break times before adjusting these punches");
    breaks = Math.round(
      pauses.reduce((n, b) => n + (Date.parse(b.break_end) - Date.parse(b.break_start)) / 60000, 0),
    );
    work = Math.round(duration) - breaks;
    if (work <= 0) return fail("Breaks cover the entire shift");
    late = computeCheckIn(shift, timeToMinutes(body.start), date).late_minutes;
    const result = computeCheckOut(shift, work, timeToMinutes(body.end), mode, late, Math.round(duration), date);
    calculated = result.status;
    early = result.early_leave_minutes;
    extra = result.overtime_minutes;
  }
  const patch = {
    status: status === "present" && mode === "work_from_home" ? "work_from_home" : status,
    work_mode: idle ? "office" : mode,
    check_in,
    check_out,
    work_minutes: work,
    late_minutes: late,
    early_leave_minutes: early,
    overtime_minutes: extra,
    total_break_minutes: breaks,
    is_regularized: true,
    regularization_reason: reasonText,
    is_auto_generated: false,
    updated_at: new Date().toISOString(),
    // A time HR changed shows as set by HR; an unchanged one keeps where it came from.
    ...(check_in !== (row?.check_in ?? null) ? { check_in_source: check_in ? "manual" : null } : {}),
    ...(check_out !== (row?.check_out ?? null) ? { check_out_source: check_out ? "manual" : null } : {}),
  };
  const override = calculated && calculated !== patch.status;
  if (calculated && override) {
    const confirmation = JSON.stringify([id, date, check_in, check_out, breaks, mode, calculated, patch.status]);
    if (body.confirmOverride !== confirmation)
      return Response.json(
        {
          confirmation,
          error:
            "Shift rules give " +
            calculated.replaceAll("_", " ") +
            " for " +
            Math.round((Date.parse(check_out!) - Date.parse(check_in!)) / 60000) +
            " minutes on site (" +
            work +
            " worked). You selected " +
            patch.status.replaceAll("_", " ") +
            ". This can change salary.",
        },
        { status: 409 },
      );
  }
  const lock = await payrollLock(db, ws, id, date);
  if (lock) return lock;
  const audit = {
    workspace_id: ws,
    entity_type: "attendance",
    entity_id: row?.id ?? id,
    performed_by: ctx.userId,
    description: date + " · " + reasonText,
    changes: {
      employee_id: id,
      date,
      before: row,
      after: patch,
      calculated,
      override: !!override,
      attempt: crypto.randomUUID(),
    },
  };
  // Persist evidence first. Only a successful conditional write gets a completion entry.
  const { error: ae } = await db.from("hr_audit_logs").insert({ ...audit, action: "correction_requested" });
  if (ae) return fail("Audit unavailable. Attendance unchanged.", 503);
  let saved: { id: string } | null = null,
    se: unknown = null;
  if (row) {
    let q = db
      .from("hr_attendance")
      .update(patch)
      .eq("workspace_id", ws)
      .eq("employee_id", id)
      .eq("id", row.id)
      .eq("date", date);
    for (const key of ["updated_at", "status", "check_in", "check_out", "work_mode", "work_minutes"] as const)
      q = row[key] == null ? q.is(key, null) : q.eq(key, row[key]);
    ({ data: saved, error: se } = await q.select("id").maybeSingle());
  } else {
    // A plain insert: if the person punched meanwhile, the unique (employee, date) row makes this fail safely.
    ({ data: saved, error: se } = await db
      .from("hr_attendance")
      .insert({ ...patch, workspace_id: ws, employee_id: id, date, shift_id: shiftId, source: "manual" })
      .select("id")
      .maybeSingle());
  }
  if (se || !saved) {
    const { error: failed } = await db
      .from("hr_audit_logs")
      .insert({ ...audit, action: se ? "correction_failed" : "correction_refused" });
    return fail(
      failed
        ? "Correction not confirmed. Review audit history and reload."
        : "Could not apply correction. Reload attendance before retrying.",
      409,
    );
  }
  const { error: log } = await db
    .from("hr_audit_logs")
    .insert({ ...audit, entity_type: "employee", entity_id: id, action: "attendance_corrected" });
  const warnings = log ? ["Audit completion needs review."] : [];
  const resolved = ["missing_checkout"];
  if (status !== "absent") resolved.push("auto_marked_absent");
  const { error: exceptionError } = await db
    .from("hr_attendance_exceptions")
    .update({
      status: "resolved",
      resolved_by: ctx.userId,
      resolved_at: patch.updated_at,
      updated_at: patch.updated_at,
      resolution_note: "Attendance corrected: " + reasonText,
    })
    .eq("workspace_id", ws)
    .eq("attendance_id", saved.id)
    .eq("employee_id", id)
    .eq("date", date)
    .eq("status", "open")
    .in("exception_type", resolved);
  if (exceptionError) warnings.push("Review open attendance exceptions.");
  return Response.json({ ok: true, warning: warnings.length ? "Correction saved. " + warnings.join(" ") : null });
}
