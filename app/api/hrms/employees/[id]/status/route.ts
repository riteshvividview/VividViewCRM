import { adminClient, getAuthContext, writeAuditLog } from "../../../attendance/_lib/helpers";
import { dataFor, employeeFacts, sendHrEmail, todayIST } from "@/lib/hrms/hr-email-send";
import { noticeLengthDays, noticeWords, type HrEmailKind } from "@/lib/hrms/hr-emails";
import { probationEnd, stageInfo, stageOf } from "@/lib/hrms/stages";

type Params = { params: Promise<{ id: string }> };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (error: string, status = 400) => json({ error }, status);
const DAY = /^\d{4}-\d\d-\d\d$/;
const day = (v: unknown) => (DAY.test(String(v ?? "")) ? String(v) : null);
const money = (v: unknown) => (Number(v) > 0 ? Math.round(Number(v)) : null);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

/**
 * One-click status changes from the profile, each with its email:
 *   { action: "stage", stage, effective_date, salary_ctc?, salary_basic?, probation_salary_ctc?, send_email }
 *       moving out of probation to Permanent sends the confirmation email
 *   { action: "promotion", new_designation, salary_ctc, salary_basic?, effective_date, reporting_manager_id?, send_email }
 *       a promotion or a salary change, with the promotion email
 *   { action: "notice", resignation_date, last_working_day?, handover_to?, send_email }
 *   { action: "active" }      back from notice
 *   { action: "inactive" }
 *   { action: "extend", probation_end_date }   probation goes on a little longer (no email)
 */
export async function POST(req: Request, { params }: Params) {
  const ctx = await getAuthContext();
  if (ctx?.role !== "super_admin") return fail("Only the CEO can change someone's status", 403);
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body?.action) return fail("Pick a change");
  const db = adminClient(), ws = ctx.workspaceId;
  const e = await employeeFacts(db, ws, id);
  if (!e) return fail("Employee not found", 404);
  if (!["active", "on_notice"].includes(e.status) && body.action !== "active") return fail("This person has left. Use Revive or Rehire on their profile.");

  const patch: Record<string, unknown> = {};
  let kind: HrEmailKind | null = null;
  let extra: Record<string, unknown> = {};
  let summary = "";
  const effective = day(body.effective_date) ?? todayIST();

  if (body.action === "stage") {
    const to = stageInfo(body.stage);
    if (!to) return fail("Pick a status");
    const from = stageOf(e);
    if (to.value === from) return fail("They already have this status");
    patch.employment_type = to.employment_type;
    patch.in_probation = to.in_probation;
    const ctc = money(body.salary_ctc), basic = money(body.salary_basic);
    if (ctc) { patch.salary_ctc = ctc; patch.salary_basic = basic && basic <= ctc ? basic : Math.round(ctc / 2); }
    if (to.in_probation) {
      // Starting probation: 3 months from the day it starts, with the probation salary if given.
      patch.probation_end_date = day(body.probation_end_date) ?? probationEnd(effective);
      const pc = money(body.probation_salary_ctc);
      if (pc) { patch.probation_salary_ctc = pc; patch.probation_salary_basic = Math.round(pc / 2); }
    } else if (e.in_probation) {
      // Confirmed: probation ends the day before, so payroll pays the full salary from the effective date.
      patch.probation_end_date = addDays(effective, -1);
    }
    // Out of probation or an internship into a permanent role: the confirmation email.
    if (to.value.startsWith("permanent") && (e.in_probation || from === "intern")) {
      kind = "confirmation";
      extra = { effective_date: effective, annual_ctc: Number(patch.salary_ctc ?? e.salary_ctc ?? 0), notice_label: noticeWords(e.notice_period_days) };
    }
    summary = `Status changed to ${to.label} from ${effective}`;
  } else if (body.action === "promotion") {
    const title = String(body.new_designation ?? "").trim().slice(0, 120);
    const ctc = money(body.salary_ctc);
    if (!title && !ctc) return fail("Enter the new designation or the new salary");
    if (title) patch.designation = title;
    if (ctc) {
      const basic = money(body.salary_basic);
      // Basic keeps the share of CTC it had before, unless it is given.
      const share = Number(e.salary_ctc) > 0 && Number(e.salary_basic) > 0 ? Number(e.salary_basic) / Number(e.salary_ctc) : 0.5;
      patch.salary_ctc = ctc;
      patch.salary_basic = basic && basic <= ctc ? basic : Math.round(ctc * share);
    }
    if (body.reporting_manager_id !== undefined) {
      const m = String(body.reporting_manager_id || "");
      if (m === id) return fail("Someone can't report to themselves");
      patch.reporting_manager_id = m || null;
    }
    let manager = e.manager;
    if (patch.reporting_manager_id !== undefined && patch.reporting_manager_id !== e.reporting_manager_id) {
      const { data: m } = patch.reporting_manager_id
        ? await db.from("hr_employees").select("full_name, profiles(full_name)").eq("workspace_id", ws).eq("id", patch.reporting_manager_id as string).maybeSingle()
        : { data: null };
      const mp = (Array.isArray(m?.profiles) ? m?.profiles[0] : m?.profiles) as { full_name?: string } | null;
      manager = mp?.full_name ?? m?.full_name ?? null;
    }
    kind = "promotion";
    extra = { designation: e.designation ?? "", new_designation: title || e.designation || "", effective_date: effective, salary_changed: !!ctc && ctc !== Number(e.salary_ctc ?? 0),
      annual_ctc: Number(patch.salary_ctc ?? e.salary_ctc ?? 0), reporting_to: manager ?? "Mr. Ritesh Poshetwar", payroll_from: day(body.payroll_from) ?? effective };
    summary = [title && title !== e.designation ? `Designation ${e.designation ?? "-"} -> ${title}` : "", ctc ? `CTC ${e.salary_ctc ?? 0} -> ${ctc}` : ""].filter(Boolean).join(", ") + ` from ${effective}`;
  } else if (body.action === "notice") {
    const resigned = day(body.resignation_date) ?? todayIST();
    const days = e.in_probation ? Number(e.probation_notice_days ?? 7) || 7 : noticeLengthDays(e.notice_period_days) || 60;
    const last = day(body.last_working_day) ?? addDays(resigned, days);
    if (last < resigned) return fail("The last working day is before the resignation date");
    Object.assign(patch, { status: "on_notice", resignation_date: resigned, date_of_exit: last });
    kind = "notice";
    extra = { resignation_date: resigned, notice_start: day(body.notice_start) ?? resigned, last_working_day: last,
      notice_label: String(body.notice_label ?? "").trim().slice(0, 60) || noticeWords(days, !!e.in_probation), handover_to: String(body.handover_to ?? "").trim().slice(0, 120) };
    summary = `On notice: resigned ${resigned}, last day ${last}`;
  } else if (body.action === "active") {
    if (e.status !== "on_notice") return fail("Only someone on notice can be made active again here");
    Object.assign(patch, { status: "active", resignation_date: null, date_of_exit: null });
    summary = "Notice withdrawn: active again";
  } else if (body.action === "inactive") {
    patch.status = "inactive";
    summary = "Marked inactive";
  } else if (body.action === "extend") {
    const end = day(body.probation_end_date);
    if (!end || !e.in_probation) return fail("Pick the new probation end date");
    patch.probation_end_date = end;
    patch.probation_alerted_at = null; // they are reminded again when the new date passes
    summary = `Probation extended to ${end}`;
  } else return fail("Pick a change");

  const { error } = await db.from("hr_employees").update({ ...patch, updated_at: new Date().toISOString() }).eq("workspace_id", ws).eq("id", id);
  if (error) return fail(error.message.includes("probation_alerted_at") ? "Run SQL 93 first." : "Could not save the change", 500);
  await writeAuditLog(db, ws, { entity_type: "hr_employee", entity_id: id, action: `status_${body.action}`, description: summary, changes: patch, performed_by: ctx.userId }).catch(() => {});

  let email: { id: string | null; status: string; error: string | null } | null = null;
  if (kind && body.send_email !== false) {
    const fresh = (await employeeFacts(db, ws, id)) ?? e;
    email = await sendHrEmail(db, { ws, kind, to: fresh.to, data: dataFor(kind, fresh, extra), actor: ctx.userId, req, employeeId: id });
  }
  return json({ ok: true, summary, email_kind: kind, email });
}
