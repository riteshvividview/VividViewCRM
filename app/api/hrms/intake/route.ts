import { createHash, randomBytes } from "node:crypto";
import { adminClient, getAuthContext } from "../attendance/_lib/helpers";
import { TEMPLATES } from "@/lib/hrms/checklist-templates";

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
  let best: [string, number, number] | null = null;
  for (const { employee_code: c } of data ?? []) {
    const m = /^(.*?)(\d+)$/.exec((c || "").trim());
    if (m && (!best || Number(m[2]) > best[1])) best = [m[1], Number(m[2]), m[2].length];
  }
  return best ? best[0] + String(best[1] + 1).padStart(best[2], "0") : "";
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
      : result(data ?? {});
  }
  if (q.has("id")) {
    const { data } = await list()
      .select("id,email,answers,documents")
      .eq("workspace_id", ctx.workspaceId)
      .eq("state", "submitted")
      .eq("id", q.get("id"))
      .maybeSingle();
    if (!data) return fail("Submission unavailable. Refresh the queue.");
    const [found, code] = await Promise.all([matches(db, ctx.workspaceId, data.email, data.answers ?? {}), nextCode(db, ctx.workspaceId)]);
    return result({ ...data, matches: found, suggested_code: code });
  }
  const { data, error } = await list()
    .select(
      "id,state,created_at,expires_at,submitted_at,name:answers->>full_name",
    )
    .eq("workspace_id", ctx.workspaceId)
    .in("state", ["submitted", "open"])
    .or("state.eq.submitted,expires_at.gt." + new Date().toISOString())
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  return error
    ? fail("Invitations unavailable. Check SQL 79 and refresh.", 503)
    : result({ items: data });
}
export async function POST(req: Request) {
  const ctx = await getAuthContext();
  if (ctx?.role !== "super_admin") return fail("Access denied", 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Expected JSON");
  const { action, id, job } = await req.json();
  const db = adminClient();
  const ws = ctx.workspaceId;
  if (action === "issue") {
    const token = randomBytes(32).toString("hex");
    const { data } = await db
      .from("hr_intake")
      .insert({
        workspace_id: ws,
        created_by: ctx.userId,
        token_hash: createHash("sha256").update(token).digest("hex"),
      })
      .select("id,expires_at")
      .single();
    return data
      ? result({ ...data, token })
      : fail("Cannot generate a link. Check SQL 79.");
  }
  if (!id || typeof id !== "string") return fail("Select an invitation");
  if (action === "revoke") {
    const { data } = await db
      .from("hr_intake")
      .update({
        state: "revoked",
        token_hash: null,
        code_hash: null,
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
    return data
      ? result(data)
      : fail("Already submitted or revoked. Refresh the queue.");
  }
  if (action === "reject") {
    const { data } = await db
      .from("hr_intake")
      .update({
        state: "revoked",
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
    return data ? result(data) : fail("Submission unavailable.");
  }
  if (action !== "approve" || !job) return fail("Invalid request");
  const { data: r } = await db
    .from("hr_intake")
    .select("email,answers")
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
    // The approval function adds two review tasks; add any standard onboarding tasks still missing.
    const eid = response.data as string;
    const { data: have } = await db.from("hr_checklist_items").select("title").eq("employee_id", eid).eq("kind", "onboarding");
    const titles = new Set((have ?? []).map((t) => t.title.trim().toLowerCase()));
    const join = Date.parse(fields.date_of_joining + "T00:00:00Z");
    const rows = TEMPLATES.onboarding.filter((t) => !titles.has(t.title.trim().toLowerCase())).map((t) => ({
      workspace_id: ws, employee_id: eid, kind: "onboarding", title: t.title, owner: t.owner,
      due_date: new Date(join + t.offsetDays * 86400000).toISOString().slice(0, 10) }));
    const added = rows.length ? await db.from("hr_checklist_items").insert(rows) : { error: null };
    return result({ id: eid, warning: added.error ? "Employee created. Apply the standard onboarding checklist from their profile." : null });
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
