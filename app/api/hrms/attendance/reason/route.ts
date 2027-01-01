import { pingHrms } from "@/app/api/hrms/attendance/_lib/live";
import { NextResponse, after } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, isMonthClosed, isValidDateString, istToday, writeAuditLog } from "../_lib/helpers";
import { notifyHR } from "../_lib/notifications";
import { payrollLock } from "../_lib/payroll-lock";

const REASON_DAYS = ["late", "half_day"];
/** A reason can be given (and the day excused) for a late or half day, or an absent day when they did come in. */
const canExplain = (r: { status: string; check_in?: string | null }) => REASON_DAYS.includes(r.status) || (r.status === "absent" && !!r.check_in);
/** Saved as the reason when staff remove a day from their list: their fault, the pay cut stays. */
const ACCEPTED_TEXT = "No reason: my fault, pay cut is fine";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * GET (HR): reasons the CEO hasn't looked at yet, newest first.
 * GET ?excused=1&from=&to= (HR): excused days in a range with the reason, for payroll.
 */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return fail("Unauthorized", 401);
  if (!isHR(ctx.role)) return fail("Forbidden", 403);
  const q = request.nextUrl.searchParams;
  if (q.get("excused")) {
    const from = q.get("from") ?? "", to = q.get("to") ?? "";
    if (!isValidDateString(from) || !isValidDateString(to)) return fail("Pick a valid range");
    const { data, error } = await adminClient().from("hr_attendance")
      .select("employee_id, date, excused_from, regularization_reason")
      .eq("workspace_id", ctx.workspaceId).not("excused_at", "is", null).gte("date", from).lte("date", to).order("date").limit(2000);
    if (error) return fail(error.message, 500);
    return NextResponse.json({ items: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const { data, error } = await adminClient().from("hr_attendance")
    .select("id, date, status, check_in, check_out, staff_reason, staff_reason_at, excused_at, hr_employees(employee_code, full_name, profiles(full_name))")
    .eq("workspace_id", ctx.workspaceId).not("staff_reason", "is", null).is("reason_seen_at", null)
    .order("staff_reason_at", { ascending: false }).limit(100);
  if (error) return fail(error.code === "42703" ? "Reasons need setup 92." : error.message, 503);
  return NextResponse.json({ items: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * POST { date, reason } (staff): tell Ritesh why they were late or on a half day. Sent once; it can't be changed.
 * POST { date, accept: true } (staff): remove the day from their list; it stays as it is (their fault).
 */
export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return fail("Unauthorized", 401);
  after(() => pingHrms(ctx.workspaceId)); // open screens refresh live
  if (!ctx.employeeId) return fail("No employee record linked to this account", 404);
  const body = await request.json().catch(() => ({}));
  const accept = body.accept === true;
  const date = String(body.date ?? ""), reason = accept ? ACCEPTED_TEXT : String(body.reason ?? "").trim();
  if (!isValidDateString(date) || date > istToday()) return fail("Pick a valid day");
  if (reason.length < 3 || reason.length > 500) return fail("Write the reason (up to 500 letters)");
  const db = adminClient();
  const { data: row } = await db.from("hr_attendance").select("id, status, check_in, check_out, excused_at, staff_reason").eq("workspace_id", ctx.workspaceId)
    .eq("employee_id", ctx.employeeId).eq("date", date).maybeSingle();
  if (row?.staff_reason) return fail("A reason was already sent for this day.", 409);
  // A forgotten clock-out: a reason (Ritesh checks and fixes the time), or accepted as it is.
  const noOut = !!row?.check_in && !row?.check_out && date < istToday();
  if (!row || (!canExplain(row) && !row.excused_at && !noOut)) return fail("A reason can only be given for a half day, or a day you came in but were marked absent.");
  // Any day until that cycle's payroll is closed.
  if (await isMonthClosed(db, ctx.workspaceId, date)) return fail("Payroll for this day is closed, so a reason can't be added now.", 409);
  if (await payrollLock(db, ctx.workspaceId, ctx.employeeId, date)) return fail("Payroll for this day is closed, so a reason can't be added now.", 409);
  const { error } = await db.from("hr_attendance").update({ staff_reason: reason, staff_reason_at: new Date().toISOString(), reason_seen_at: null }).eq("id", row.id);
  if (error) return fail(error.code === "42703" ? "Reasons need setup 92." : "Could not save the reason", 500);
  const { data: me } = await db.from("hr_employees").select("employee_code, full_name, profiles(full_name)").eq("id", ctx.employeeId).maybeSingle();
  const name = (me?.profiles as unknown as { full_name?: string } | null)?.full_name || me?.full_name || me?.employee_code || "An employee";
  const nice = new Date(date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  await notifyHR(db, ctx.workspaceId, {
    type: "hr_request",
    title: accept ? `${name} accepted ${noOut ? "the missing clock-out" : row.status === "absent" ? "being marked absent" : "the half day"} on ${nice} (no reason)` : noOut ? `${name}: no clock-out on ${nice}` : `${name}: reason for ${row.status === "late" ? "coming late" : row.status === "absent" ? "being marked absent" : "the half day"} on ${nice}`,
    body: reason.length > 160 ? reason.slice(0, 157) + "…" : reason,
    entity_type: "attendance_reason", entity_id: row.id,
  }, [ctx.userId]).catch(() => {});
  return NextResponse.json({ ok: true });
}

/**
 * PATCH { id, action } (HR): "seen" marks a reason read; "excuse" turns a late or half day into present;
 * "unexcuse" puts it back. The employee is not told about any of these.
 */
export async function PATCH(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return fail("Unauthorized", 401);
  after(() => pingHrms(ctx.workspaceId)); // open screens refresh live
  if (!isHR(ctx.role)) return fail("Forbidden", 403);
  const body = await request.json().catch(() => ({}));
  const db = adminClient();
  if (body.action === "excuse_all") return excuseAll(ctx, body);
  const { data: row } = await db.from("hr_attendance").select("id, employee_id, date, status, check_in, late_minutes, excused_at, excused_from")
    .eq("workspace_id", ctx.workspaceId).eq("id", String(body.id ?? "")).maybeSingle();
  if (!row) return fail("Attendance day not found", 404);
  const now = new Date().toISOString();
  if (body.action === "seen") {
    await db.from("hr_attendance").update({ reason_seen_at: now }).eq("id", row.id);
    return NextResponse.json({ ok: true });
  }
  if (body.action !== "excuse" && body.action !== "unexcuse") return fail("Choose an action");
  if (await isMonthClosed(db, ctx.workspaceId, row.date)) return fail("This month is closed for payroll. Reopen it first.", 409);
  const locked = await payrollLock(db, ctx.workspaceId, row.employee_id, row.date);
  if (locked) return locked;
  let patch: Record<string, unknown>;
  if (body.action === "excuse") {
    if (row.excused_at) return NextResponse.json({ ok: true });
    if (!canExplain(row)) return fail("Only a late day, a half day, or an absent day with a check-in can be excused.");
    // The reason is kept so the CEO and HR can see why at payroll time.
    const why = typeof body.reason === "string" ? body.reason.trim() : "";
    if (why.length < 3 || why.length > 500) return fail("Write the reason for the excuse");
    patch = { status: "present", late_minutes: 0, excused_at: now, excused_by: ctx.userId, excused_from: row.status, reason_seen_at: now, is_regularized: true, regularization_reason: why };
  } else {
    if (!row.excused_at) return NextResponse.json({ ok: true });
    patch = { status: row.excused_from ?? "late", excused_at: null, excused_by: null, excused_from: null, regularization_reason: null };
  }
  const { error } = await db.from("hr_attendance").update(patch).eq("id", row.id);
  if (error) return fail("Could not update the day", 500);
  await writeAuditLog(db, ctx.workspaceId, {
    entity_type: "attendance", entity_id: row.id, action: body.action,
    description: `${body.action === "excuse" ? "Excused" : "Undid excuse for"} ${row.status} on ${row.date}${body.action === "excuse" ? `: ${String(body.reason).trim()}` : ""}`, performed_by: ctx.userId,
  }).catch(() => {});
  return NextResponse.json({ ok: true });
}

/**
 * "Excuse all" (HR): one reason for everyone picked on a day, e.g. the CEO let everyone leave early.
 * Only half days (and late days, if picked) that are not already excused are changed; each becomes Present, same as Excuse.
 */
async function excuseAll(ctx: NonNullable<Awaited<ReturnType<typeof getAuthContext>>>, body: { date?: unknown; ids?: unknown; reason?: unknown }) {
  const date = String(body.date ?? ""), why = typeof body.reason === "string" ? body.reason.trim() : "";
  const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
  if (!isValidDateString(date) || date > istToday()) return fail("Pick a valid day");
  if (why.length < 3 || why.length > 500) return fail("Write the reason for the excuse");
  if (!ids.length) return fail("Pick at least one person");
  const db = adminClient();
  if (await isMonthClosed(db, ctx.workspaceId, date)) return fail("This month is closed for payroll. Reopen it first.", 409);
  const { data: rows } = await db.from("hr_attendance").select("id, employee_id, status, check_in, excused_at")
    .eq("workspace_id", ctx.workspaceId).eq("date", date).in("id", ids);
  const now = new Date().toISOString();
  let done = 0; const skipped: string[] = [];
  for (const row of rows ?? []) {
    if (row.excused_at || !canExplain(row)) { skipped.push(row.id); continue; }
    if (await payrollLock(db, ctx.workspaceId, row.employee_id, date)) { skipped.push(row.id); continue; }
    const { error } = await db.from("hr_attendance").update({
      status: "present", late_minutes: 0, excused_at: now, excused_by: ctx.userId, excused_from: row.status,
      reason_seen_at: now, is_regularized: true, regularization_reason: why,
    }).eq("id", row.id).is("excused_at", null);
    if (error) { skipped.push(row.id); continue; }
    done++;
    await writeAuditLog(db, ctx.workspaceId, {
      entity_type: "attendance", entity_id: row.id, action: "excuse",
      description: `Excused ${row.status} on ${date} (Excuse all): ${why}`, performed_by: ctx.userId,
    }).catch(() => {});
  }
  return NextResponse.json({ ok: true, excused: done, skipped: skipped.length });
}
