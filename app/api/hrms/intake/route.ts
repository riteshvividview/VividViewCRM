import { nextEmployeeCode } from "@/lib/hrms/employee-code";
import { createHash, randomBytes } from "node:crypto";
import { adminClient, getAuthContext } from "../attendance/_lib/helpers";
import { TEMPLATES } from "@/lib/hrms/checklist-templates";
import { sendEmail } from "@/lib/brevo/client";
import { appUrl } from "@/lib/auth/server";
import { clock, recipients, sendHrEmail, todayIST } from "@/lib/hrms/hr-email-send";
import { probationEnd, stageInfo } from "@/lib/hrms/stages";

const DAY = /^\d{4}-\d\d-\d\d$/;
/** What the CEO decides when inviting someone: kept on the invitation and filled in on approval. */
function readPlan(p: Record<string, unknown> | undefined) {
  const n = (v: unknown) => (Number(v) > 0 ? Math.round(Number(v)) : null);
  const joining = DAY.test(String(p?.date_of_joining ?? "")) ? String(p!.date_of_joining) : null;
  const stage = stageInfo(p?.stage)?.value ?? "probation_full";
  const plan = {
    designation: String(p?.designation ?? "").trim().slice(0, 120) || null,
    report_to: String(p?.report_to ?? "").trim().slice(0, 120) || "Mr. Ritesh Poshetwar",
    date_of_joining: joining,
    stage,
    salary_ctc: n(p?.salary_ctc), salary_basic: n(p?.salary_basic),
    probation_salary_ctc: n(p?.probation_salary_ctc), probation_salary_basic: n(p?.probation_salary_basic),
    probation_end_date: DAY.test(String(p?.probation_end_date ?? "")) ? String(p!.probation_end_date)
      : joining && stageInfo(stage)?.in_probation ? probationEnd(joining) : null,
  };
  return plan;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// People already on record with the same PAN, email or phone: usually a returning employee who should be revived or rehired instead.
async function matches(db: ReturnType<typeof adminClient>, ws: string, email: string, a: Record<string, string>) {
  const phone = (a.phone || "").replace(/\D/g, "").slice(-10);
  const { data } = await db.from("hr_employees").select("id,full_name,employee_code,status,pan_number,personal_email,phone").eq("workspace_id", ws).limit(2000);
  return (data ?? []).filter((e) => (a.pan_number && (e.pan_number || "").trim().toUpperCase() === a.pan_number) ||
    (email && (e.personal_email || "").trim().toLowerCase() === email) ||
    (phone.length === 10 && (e.phone || "").replace(/\D/g, "").slice(-10) === phone))
    .map((e) => ({ id: e.id, name: e.full_name, code: e.employee_code, status: e.status }));
}
// Next number after the highest code that ends in digits, keeping its prefix and width (VV-096 -> VV-097).
async function nextCode(db: ReturnType<typeof adminClient>, ws: string) {
  const { data } = await db.from("hr_employees").select("employee_code").eq("workspace_id", ws).limit(2000);
  return nextEmployeeCode((data ?? []).map((r) => r.employee_code));
}

// Stored documents ("storage:<path>") become short-lived private links; older ones are already data URLs.
async function viewable(db: ReturnType<typeof adminClient>, docs: Record<string, string> | null) {
  const out: Record<string, string> = {};
  for (const [slot, v] of Object.entries(docs ?? {})) {
    if (!v.startsWith("storage:")) { out[slot] = v; continue; }
    const { data } = await db.storage.from("hr-documents").createSignedUrl(v.slice(8), 900);
    if (data?.signedUrl) out[slot] = data.signedUrl;
  }
  return out;
}
// Files of a discarded submission are removed with it.
async function dropFiles(db: ReturnType<typeof adminClient>, id: string) {
  const { data } = await db.storage.from("hr-documents").list("intake/" + id);
  if (data?.length) await db.storage.from("hr-documents").remove(data.map((f) => `intake/${id}/${f.name}`));
}

function result(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
const fail = (error: string, status = 400) => result({ error }, status);
export async function GET(req: Request) {
  const ctx = await getAuthContext();
  if (ctx?.role !== "super_admin") return fail("Access denied", 403);
  const db = adminClient();
  const q = new URL(req.url).searchParams;
  const list = () => db.from("hr_intake");
  if (q.has("employee")) {
    const { data, error } = await list()
      .select("documents")
      .eq("workspace_id", ctx.workspaceId)
      .eq("state", "approved")
      .eq("employee_id", q.get("employee"))
      .maybeSingle();
    return error
      ? fail("Cannot load onboarding documents")
      : result({ documents: await viewable(db, data?.documents ?? null) });
  }
  if (q.has("id")) {
    const { data } = await list()
      .select("id,email,personal_email,plan,answers,documents")
      .eq("workspace_id", ctx.workspaceId)
      .eq("state", "submitted")
      .eq("id", q.get("id"))
      .maybeSingle();
    if (!data) return fail("Submission unavailable. Refresh the queue.");
    const [found, code] = await Promise.all([matches(db, ctx.workspaceId, data.email, data.answers ?? {}), nextCode(db, ctx.workspaceId)]);
    return result({ ...data, documents: await viewable(db, data.documents), matches: found, suggested_code: code });
  }
  const { data, error } = await list()
    .select(
      "id,state,created_at,expires_at,submitted_at,opened_at,invitee_name,personal_email,plan,name:answers->>full_name",
    )
    .eq("workspace_id", ctx.workspaceId)
    .in("state", ["submitted", "open"])
    .or("state.eq.submitted,expires_at.gt." + new Date().toISOString())
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) return fail("Invitations unavailable. Check SQL 93 and refresh.", 503);
  // The latest welcome email of each invitation, so the CEO sees whether it went.
  const ids = (data ?? []).map((r) => r.id);
  const { data: mails } = ids.length
    ? await db.from("hr_emails").select("id,intake_id,status,error,sent_at,created_at").eq("workspace_id", ctx.workspaceId).eq("kind", "welcome").in("intake_id", ids).order("created_at", { ascending: false })
    : { data: [] };
  const last = new Map<string, unknown>();
  for (const m of mails ?? []) if (!last.has(m.intake_id)) last.set(m.intake_id, { id: m.id, status: m.status, error: m.error, sent_at: m.sent_at });
  return result({ items: (data ?? []).map((r) => ({ ...r, welcome: last.get(r.id) ?? null })) });
}
export async function POST(req: Request) {
  const ctx = await getAuthContext();
  if (ctx?.role !== "super_admin") return fail("Access denied", 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Expected JSON");
  const body = await req.json();
  const { action, id, job, name } = body;
  const db = adminClient();
  const ws = ctx.workspaceId;
  if (action === "issue") {
    const invitee = String(name ?? "").trim().replace(/\s+/g, " ");
    if (invitee.length < 2 || invitee.length > 120) return fail("Enter the employee's name");
    const personal = recipients(body.personal_email)[0] ?? null;
    if (!personal) return fail("Enter their personal email: the welcome email and onboarding form go there");
    const plan = readPlan(body.plan);
    if (!plan.date_of_joining) return fail("Enter the joining date");
    if (plan.salary_basic && plan.salary_ctc && plan.salary_basic > plan.salary_ctc) return fail("Basic can't be more than the CTC");
    const token = randomBytes(32).toString("hex");
    const { data } = await db
      .from("hr_intake")
      .insert({
        workspace_id: ws,
        created_by: ctx.userId,
        invitee_name: invitee,
        personal_email: personal,
        plan,
        token_hash: createHash("sha256").update(token).digest("hex"),
      })
      .select("id,expires_at")
      .single();
    if (!data) return fail("Cannot generate a link. Check SQL 93.");
    const { data: shift } = await db.from("hr_shifts").select("start_time").eq("workspace_id", ws).eq("is_default", true).eq("status", "active").limit(1).maybeSingle();
    const sent = body.send_email === false ? null : await sendHrEmail(db, {
      ws, kind: "welcome", to: [personal], actor: ctx.userId, req, intakeId: data.id,
      data: { date: todayIST(), name: invitee, designation: plan.designation ?? "", joining_date: plan.date_of_joining, report_to: plan.report_to, reporting_time: clock(shift?.start_time),
        onboarding_link: `${appUrl(req)}/join#${token}` },
    });
    return result({ ...data, token, emailed: sent?.status === "sent", email_error: sent?.error ?? null });
  }
  if (!id || typeof id !== "string") return fail("Select an invitation");
  if (action === "revoke") {
    const { data } = await db
      .from("hr_intake")
      .update({
        state: "revoked",
        token_hash: null,
        code_hash: null,
        personal_email: null,
        answers: null,
        email: null,
        documents: null,
        reviewed_by: ctx.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("workspace_id", ws)
      .eq("id", id)
      .eq("state", "open")
      .select("id")
      .maybeSingle();
    if (data) await dropFiles(db, id);
    return data
      ? result(data)
      : fail("Already submitted or revoked. Refresh the queue.");
  }
  if (action === "reject") {
    const { data } = await db
      .from("hr_intake")
      .update({
        state: "revoked",
        personal_email: null,
        answers: null,
        email: null,
        documents: null,
        reviewed_by: ctx.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("workspace_id", ws)
      .eq("id", id)
      .eq("state", "submitted")
      .select("id")
      .maybeSingle();
    if (data) await dropFiles(db, id);
    return data ? result(data) : fail("Submission unavailable.");
  }
  if (action !== "approve" || !job) return fail("Invalid request");
  // The status the CEO picked (for example "Probation - Full time") decides the employment type.
  const stage = stageInfo(job.stage);
  if (stage) { job.employment_type = stage.employment_type; job.status = job.status || "active"; }
  const { data: r } = await db
    .from("hr_intake")
    .select("email,personal_email,answers")
    .eq("workspace_id", ws)
    .eq("id", id)
    .eq("state", "submitted")
    .maybeSingle();
  if (!r) return fail("Already reviewed or unavailable.");
  const salary = Number(job.salary_ctc),
    basic = Number(job.salary_basic);
  if (
    !job.employee_code?.trim() ||
    !job.designation?.trim() ||
    !job.date_of_joining ||
    !Number.isFinite(salary + basic) ||
    salary < 0 ||
    basic < 0 ||
    basic > salary ||
    !["full_time", "part_time", "contract", "intern", "freelancer"].includes(
      job.employment_type,
    ) ||
    !["office", "remote", "hybrid"].includes(job.work_location) ||
    !["active", "on_notice", "inactive"].includes(job.status)
  )
    return fail("Check employment details and annual salary.");
  const fields = {
    employee_code: job.employee_code.trim().toUpperCase(),
    designation: job.designation.trim(),
    date_of_joining: job.date_of_joining,
    employment_type: job.employment_type,
    status: job.status,
    department_id: job.department_id || null,
    reporting_manager_id: job.reporting_manager_id || null,
    shift_id: job.shift_id || null,
    work_location: job.work_location,
    salary_ctc: salary,
    salary_basic: basic,
  };
  const { data, error } = await db.auth.admin.createUser({
    email: r.email,
    email_confirm: true,
    user_metadata: { full_name: r.answers.full_name },
    app_metadata: { invite_pending: true, intake_id: id },
  });
  if (error || !data.user)
    return fail(
      "Login could not be created. Check for an existing account before retrying.",
    );
  const uid = data.user.id;
  const response = await db.rpc("hr_approve_intake", {
    inv: id,
    ws,
    actor: ctx.userId,
    account_id: uid,
    job: fields,
  });
  if (response.data) {
    // Probation end and probation pay are set right after the approval function creates the employee.
    const pc = Number(job.probation_salary_ctc), pb = Number(job.probation_salary_basic);
    const inProbation = stage ? stage.in_probation : !!job.probation_end_date;
    const extra = {
      probation_end_date: DAY.test(job.probation_end_date ?? "") ? job.probation_end_date
        : inProbation ? probationEnd(fields.date_of_joining) : null,
      probation_salary_ctc: pc > 0 ? pc : null,
      probation_salary_basic: pb > 0 && pb <= (pc || Infinity) ? pb : null,
      in_probation: inProbation,
      // Emails go to both: the personal one the CEO entered and the work one they signed up with.
      ...(r.personal_email ? { personal_email: r.personal_email } : {}),
      work_email: r.email,
    };
    await db.from("hr_employees").update(extra).eq("id", response.data as string).eq("workspace_id", ws);
    await db.from("hr_emails").update({ employee_id: response.data as string }).eq("workspace_id", ws).eq("intake_id", id);
    // The approval function adds two review tasks; add any standard onboarding tasks still missing.
    const eid = response.data as string;
    const { data: have } = await db.from("hr_checklist_items").select("title").eq("employee_id", eid).eq("kind", "onboarding");
    const titles = new Set((have ?? []).map((t) => t.title.trim().toLowerCase()));
    const join = Date.parse(fields.date_of_joining + "T00:00:00Z");
    const rows = TEMPLATES.onboarding.filter((t) => !titles.has(t.title.trim().toLowerCase())).map((t) => ({
      workspace_id: ws, employee_id: eid, kind: "onboarding", title: t.title, owner: t.owner,
      due_date: new Date(join + t.offsetDays * 86400000).toISOString().slice(0, 10) }));
    const added = rows.length ? await db.from("hr_checklist_items").insert(rows) : { error: null };
    // Welcome email: they are officially added, with the app link to activate their account.
    let emailed = false;
    try {
      const { data: company } = await db.from("workspaces").select("name").eq("id", ws).maybeSingle();
      const org = company?.name ?? "the company";
      const link = `${appUrl(req)}/auth/activate?email=${encodeURIComponent(r.email)}`;
      const when = new Date(fields.date_of_joining + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
      await sendEmail({
        to: r.email,
        subject: `Welcome to ${org}: you have been officially added`,
        htmlContent: `<p>Hi ${esc(r.answers.full_name)},</p>
<p>You have been officially added to <b>${esc(org)}</b> as <b>${esc(fields.designation)}</b> (employee ID ${esc(fields.employee_code)}), joining on ${esc(when)}.</p>
<p>Activate your account to sign in to the company app:</p>
<p><a href="${link}" style="display:inline-block;background:#6d28d9;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Activate my account</a></p>
<p>Use this email address. We will send you a code to set your password.</p>
<p>If the button doesn't work, open ${esc(appUrl(req))} and choose "Activate your account".</p>`,
      });
      emailed = true;
    } catch {}
    return result({ id: eid, emailed, warning: added.error ? "Employee created. Apply the standard onboarding checklist from their profile." : null });
  }
  // Never remove a login after an ambiguous transport failure.
  if (!response.error?.code || response.status >= 500)
    return fail(
      "Approval outcome uncertain. Check Employees and User Management before retrying.",
      503,
    );
  const cleanup = await db.auth.admin.deleteUser(uid);
  if (cleanup.error)
    return fail(
      "Approval failed. Check User Management for an incomplete login.",
      503,
    );
  return fail(
    "Approval failed. Check existing employees, PAN, employee code, shift and department.",
  );
}
