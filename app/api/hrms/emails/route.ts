import { adminClient, getAuthContext } from "../attendance/_lib/helpers";
import { renderHrEmail, HR_EMAIL_KINDS, type HrEmailData, type HrEmailKind } from "@/lib/hrms/hr-emails";
import { dataFor, employeeFacts, freshJoinLink, logoUrl, sendHrEmail, todayIST } from "@/lib/hrms/hr-email-send";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (error: string, status = 400) => json({ error }, status);
const isKind = (k: unknown): k is HrEmailKind => (HR_EMAIL_KINDS as readonly string[]).includes(String(k));

/** Sample values so the CEO can look at a template without picking anyone. */
const SAMPLE: HrEmailData = {
  name: "Rahul Sharma", designation: "Graphic Designer", new_designation: "Senior Graphic Designer", joining_date: todayIST(),
  effective_date: todayIST(), annual_ctc: 600000, notice_label: "2 months", resignation_date: todayIST(), notice_start: todayIST(),
  last_working_day: todayIST(), handover_to: "Team lead", reporting_to: "Mr. Ritesh Poshetwar", reporting_time: "9:45 AM",
  onboarding_link: "https://vivid-crm.vercel.app/join",
};

/**
 * GET ?employee_id= | ?intake_id=   the emails sent to someone, newest first
 * GET ?preview=<kind>[&employee_id=|&id=<email>]   the email as a page (sample values when nobody is picked)
 */
export async function GET(req: Request) {
  const ctx = await getAuthContext();
  if (ctx?.role !== "super_admin") return fail("Access denied", 403);
  const db = adminClient();
  const q = new URL(req.url).searchParams;
  // Where an employee's emails go (personal, work and login email).
  if (q.has("recipients")) {
    const facts = await employeeFacts(db, ctx.workspaceId, q.get("recipients")!);
    return facts ? json({ to: facts.to }) : fail("Employee not found", 404);
  }
  const preview = q.get("preview");
  if (preview !== null) {
    let kind = preview as HrEmailKind, data: HrEmailData = { ...SAMPLE, date: todayIST() };
    const id = q.get("id"), emp = q.get("employee_id");
    let typed: HrEmailData = {};
    try { typed = JSON.parse(q.get("data") ?? "{}"); } catch {}
    typed = Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== undefined && v !== null && v !== ""));
    if (id) {
      const { data: row } = await db.from("hr_emails").select("kind, data").eq("workspace_id", ctx.workspaceId).eq("id", id).maybeSingle();
      if (!row) return new Response("Email not found", { status: 404 });
      kind = row.kind as HrEmailKind; data = row.data as HrEmailData;
    } else if (emp) {
      if (!isKind(kind)) return new Response("Unknown email", { status: 400 });
      const facts = await employeeFacts(db, ctx.workspaceId, emp);
      if (!facts) return new Response("Employee not found", { status: 404 });
      data = dataFor(kind, facts, typed);
    } else data = { ...data, ...typed };
    if (!isKind(kind)) return new Response("Unknown email", { status: 400 });
    const { html } = renderHrEmail(kind, data, logoUrl(req));
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Frame-Options": "SAMEORIGIN" } });
  }
  const emp = q.get("employee_id"), intake = q.get("intake_id");
  if (!emp && !intake) return fail("Pick an employee");
  let list = db.from("hr_emails").select("id, kind, to_emails, subject, status, error, sent_at, created_at").eq("workspace_id", ctx.workspaceId);
  list = emp ? list.eq("employee_id", emp) : list.eq("intake_id", intake!);
  const { data, error } = await list.order("created_at", { ascending: false }).limit(50);
  return error ? fail("Email log unavailable. Run SQL 93.", 503) : json({ items: data });
}

/**
 * { action: "resend", id }                           send a recorded email again
 * { action: "send", kind, employee_id, data? }       send a new one now
 */
export async function POST(req: Request) {
  const ctx = await getAuthContext();
  if (ctx?.role !== "super_admin") return fail("Access denied", 403);
  const body = await req.json().catch(() => ({}));
  const db = adminClient(), ws = ctx.workspaceId;
  if (body.action === "resend") {
    const { data: row } = await db.from("hr_emails").select("id, kind, data, to_emails, employee_id, intake_id").eq("workspace_id", ws).eq("id", body.id).maybeSingle();
    if (!row) return fail("Email not found");
    // Send to their current addresses: an email added later is included.
    let to = row.to_emails as string[];
    if (row.employee_id) {
      const facts = await employeeFacts(db, ws, row.employee_id);
      if (facts?.to.length) to = facts.to;
    }
    // Sent again today: the date at the top is today's.
    const data = { ...(row.data as HrEmailData), date: todayIST() };
    // A welcome email carries the onboarding form: a new link while the form is still open, none after it is filled in.
    if (row.kind === "welcome") {
      delete data.onboarding_link;
      if (row.intake_id) {
        const link = await freshJoinLink(db, ws, row.intake_id, req);
        if (link) data.onboarding_link = link;
      }
    }
    const r = await sendHrEmail(db, { ws, kind: row.kind as HrEmailKind, to, data, actor: ctx.userId, req, employeeId: row.employee_id, intakeId: row.intake_id, retry: row.id });
    return r.status === "sent" ? json(r) : fail(`Not sent: ${r.error}`, 502);
  }
  if (body.action === "send") {
    if (!isKind(body.kind)) return fail("Pick an email");
    const facts = await employeeFacts(db, ws, String(body.employee_id ?? ""));
    if (!facts) return fail("Employee not found");
    if (body.kind === "welcome") return fail("The welcome email is sent with the onboarding link");
    const r = await sendHrEmail(db, { ws, kind: body.kind, to: facts.to, data: dataFor(body.kind, facts, body.data ?? {}), actor: ctx.userId, req, employeeId: facts.id });
    return r.status === "sent" ? json(r) : fail(`Not sent: ${r.error}`, 502);
  }
  return fail("Invalid request");
}
