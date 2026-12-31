import { NextResponse } from "next/server";
import { aadhaarOk, panOk } from "@/lib/hrms/id-checks";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, writeAuditLog } from "../../attendance/_lib/helpers";
import { notifyHR, notifyUsers } from "../../attendance/_lib/notifications";

type Params = { params: Promise<{ id: string }> };
async function lifecycle(request:NextRequest, {params}:Params, left:boolean) {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return NextResponse.json({error:"Forbidden"},{status:403});
  const {id} = await params;
  const body=await request.json().catch(()=>null);
  const action=left?"left":body?.action;
  if (!["revive","rehire","inactive","left","correct"].includes(action)||!body)
    return NextResponse.json({error:"Enter the departure details or choose a valid action"},{status:400});
  if(action==="correct" && ctx.role!=="super_admin")return NextResponse.json({error:"Forbidden"},{status:403});
  const {reason,joined,last_working_day,resignation_date,exit_type,fnf_amount,expected}=body;
  const extended=["left","rehire","correct"].includes(action);
  const {error} = await adminClient().rpc(extended?"hr_employment_action":"hr_lifecycle",{
    ws:ctx.workspaceId, actor:ctx.userId, eid:id, operation:action, patch:{payroll_ack:body.payroll_ack,reason,joined:joined||null,last_working_day,resignation_date,exit_type,fnf_amount,id:body.id,expected}
  });
  if (error) return NextResponse.json({error:error.code==="PGRST202"?"Check employee setup 77 and 78.":error.message},{status:409});
  return NextResponse.json({success:true});
}
export function DELETE(request:NextRequest, params:Params) { return lifecycle(request,params,true); }
export function POST(request:NextRequest, params:Params) { return lifecycle(request,params,false); }

const EMPLOYEE_SELECT =
  "*, hr_departments!department_id(id, name), manager:reporting_manager_id(id, employee_code, full_name, profiles(full_name)), full_name, profiles(full_name, avatar_url, role)";

const EDITABLE_FIELDS = [
  "employee_code", "attendance_number", "designation", "department_id", "reporting_manager_id", "employment_type", "time_type", "location_exempt",
  "date_of_joining", "probation_end_date", "work_location", "notice_period_days", "probation_notice_days",
  "probation_salary_ctc", "probation_salary_basic",
  "date_of_birth", "gender", "phone", "personal_email", "blood_group", "marital_status",
  "current_address", "permanent_address",
  "salary_ctc", "salary_basic", "wfh_cut_percent", "pan_number", "aadhaar_number", "uan_number",
  "bank_name", "bank_ifsc", "bank_account_number",
  "emergency_contact_name", "emergency_contact_phone", "emergency_contact_relation",
];
/** Bank details people add themselves, once. After that only HR can change them (so pay can't be redirected quietly). */
const SELF_FILL: Record<string, { label: string; ok: RegExp }> = {
  bank_name: { label: "bank name", ok: /^.{2,80}$/ },
  bank_ifsc: { label: "IFSC code", ok: /^[A-Z]{4}0[A-Z0-9]{6}$/ },
  bank_account_number: { label: "account number", ok: /^\d{8,18}$/ },
};
/** Personal details people can change themselves at any time. */
const SELF_EDIT: Record<string, { label: string; check?: (v: string) => string | null; clean?: (v: string) => string }> = {
  phone: { label: "phone", clean: (v) => v.replace(/[^\d+]/g, ""), check: (v) => /^\+?\d{10,13}$/.test(v) ? null : "Check the phone number" },
  personal_email: { label: "personal email", clean: (v) => v.toLowerCase(), check: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Check the personal email" },
  date_of_birth: { label: "date of birth", check: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v < new Date().toISOString().slice(0, 10) ? null : "Check the date of birth" },
  blood_group: { label: "blood group", clean: (v) => v.toUpperCase().replace(/\s/g, ""), check: (v) => /^(A|B|AB|O)[+-]$/.test(v) ? null : "Blood group looks like A+, O- or AB+" },
  marital_status: { label: "marital status", clean: (v) => v.toLowerCase(), check: (v) => ["single", "married", "divorced", "widowed"].includes(v) ? null : "Choose a marital status" },
  current_address: { label: "current address", check: (v) => v.length <= 500 ? null : "Address is too long" },
  permanent_address: { label: "permanent address", check: (v) => v.length <= 500 ? null : "Address is too long" },
  emergency_contact_name: { label: "emergency contact name", check: (v) => v.length <= 100 ? null : "Name is too long" },
  emergency_contact_phone: { label: "emergency contact phone", clean: (v) => v.replace(/[^\d+]/g, ""), check: (v) => /^\+?\d{10,13}$/.test(v) ? null : "Check the emergency contact phone" },
  emergency_contact_relation: { label: "emergency contact relation", check: (v) => v.length <= 50 ? null : "Relation is too long" },
  pan_number: { label: "PAN", clean: (v) => v.replace(/\s/g, "").toUpperCase(), check: (v) => panOk(v) ? null : "Check the PAN: it should look like ABCPE1234F (the 4th letter is P for a person)" },
  aadhaar_number: { label: "Aadhaar", clean: (v) => v.replace(/\s/g, ""), check: (v) => aadhaarOk(v) ? null : "Check the Aadhaar number: it should be 12 digits" },
  uan_number: { label: "UAN", clean: (v) => v.replace(/\s/g, ""), check: (v) => /^\d{12}$/.test(v) ? null : "The UAN is 12 digits" },
};
const NUMERIC_FIELDS = new Set(["salary_ctc", "salary_basic", "notice_period_days", "probation_notice_days", "probation_salary_ctc", "probation_salary_basic"]);
/** Numbers where empty means "not set" rather than 0. */
const OPTIONAL_NUMBERS = new Set(["probation_notice_days", "probation_salary_ctc", "probation_salary_basic"]);

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role) && ctx.employeeId !== id) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data, error } = await adminClient()
    .from("hr_employees")
    .select(EMPLOYEE_SELECT)
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (_request.nextUrl.searchParams.has("settlement") && isHR(ctx.role)) {
    const db = adminClient();
    const source = (table:string, fields:string) => db.from(table).select(fields).eq("workspace_id",ctx.workspaceId).eq("employee_id",id);
    const sources = await Promise.all([
      source("hr_exits","*").order("created_at",{ascending:false}),
      source("hr_assets","name").eq("status","assigned"),
      source("hr_loans","outstanding").eq("status","active"),
      source("hr_expense_claims","amount,status").in("status",["approved","pending"]).is("payroll_run_id",null),
      source("hr_leave_payouts","amount").eq("status","pending").is("payroll_run_id",null),
      source("hr_checklist_items","title,lifecycle_exit_id").eq("kind","offboarding").eq("done",false),
      source("hr_payslips","net_salary,status,period_from,period_to").order("year",{ascending:false}).order("month",{ascending:false}).limit(1)
    ]);
    for (const result of sources) if (result.error) return NextResponse.json({error:result.error.message},{status:400});
    const [exits,assets,loans,expenses,payouts,tasks,slips] = sources.map(r=>r.data);
    return NextResponse.json({canSettle:ctx.employeeId!==id,canCorrect:ctx.role==="super_admin" && ctx.employeeId!==id,exits,assets,loans,expenses,payouts,tasks,slip:slips?.[0]});
  }
  // Work email: the one on file, else their ViVi login (the company email they sign in with).
  const row = data as unknown as { work_email?: string | null; user_id?: string | null };
  let workEmail = row.work_email ?? null;
  if (!workEmail && row.user_id) workEmail = (await adminClient().auth.admin.getUserById(row.user_id)).data.user?.email ?? null;
  return NextResponse.json({ employee: { ...data, work_email_shown: workEmail }, canEdit: isHR(ctx.role), canFill: !isHR(ctx.role) });
}

async function selfFill(id: string, workspaceId: string, userId: string, body: Record<string, unknown>) {
  const admin = adminClient();
  const { data: mine } = await admin.from("hr_employees").select("*").eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
  if (!mine) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const update: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const [key, raw] of Object.entries(body)) {
    const edit = Object.hasOwn(SELF_EDIT, key) ? SELF_EDIT[key] : null;
    if (edit) {
      const text = String(raw ?? "").trim();
      const value = text ? (edit.clean ? edit.clean(text) : text) : null;
      if (value === (mine[key] ?? null)) continue;
      // Aadhaar and PAN: a number already on file can be kept as it is, even if it was saved before these checks.
      if (value != null && edit.check) { const problem = edit.check(value); if (problem) return NextResponse.json({ error: problem }, { status: 400 }); }
      update[key] = value;
      changed.push(edit.label);
      continue;
    }
    const rule = Object.hasOwn(SELF_FILL, key) ? SELF_FILL[key] : null;
    if (!rule) return NextResponse.json({ error: "Only HR can change this" }, { status: 403 });
    if (mine[key]) return NextResponse.json({ error: `Your ${rule.label} is already saved. Ask HR to change it.` }, { status: 403 });
    const text = String(raw ?? "").trim();
    const value = key === "bank_name" ? text : text.replace(/\s/g, "").toUpperCase();
    if (!rule.ok.test(value)) return NextResponse.json({ error: `Check the ${rule.label}: it doesn't look right` }, { status: 400 });
    update[key] = value;
    changed.push(rule.label);
  }
  if (!Object.keys(update).length) return NextResponse.json({ ok: true, unchanged: true });
  const { error } = await admin.from("hr_employees").update({ ...update, updated_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", workspaceId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await writeAuditLog(admin, workspaceId, {
    entity_type: "employee", entity_id: id, action: "update",
    description: `Changed their own ${changed.join(", ")}`, performed_by: userId,
  }).catch(() => {});
  // HR hears about changes to ID and bank numbers, so payroll and records stay right.
  const ids = changed.filter((c) => ["PAN", "Aadhaar", "UAN", "bank name", "IFSC code", "account number"].includes(c));
  if (ids.length) {
    await notifyHR(admin, workspaceId, {
      type: "hr_request", title: `${mine.full_name || mine.employee_code} updated their ${ids.join(", ")}`,
      body: "Changed on their HR profile.", entity_type: "employee", entity_id: id,
    }, [userId]).catch(() => {});
  }
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (!isHR(ctx.role)) {
    if (ctx.employeeId !== id) return NextResponse.json({ error: "Only HR can edit employee records" }, { status: 403 });
    return selfFill(id, ctx.workspaceId, ctx.userId, body);
  }
  const update: Record<string, unknown> = {};
  for (const key of EDITABLE_FIELDS) {
    if (!(key in body)) continue;
    const raw = body[key];
    if (raw === "" || raw === undefined || raw === null) update[key] = NUMERIC_FIELDS.has(key) && !OPTIONAL_NUMBERS.has(key) ? 0 : null;
    else update[key] = NUMERIC_FIELDS.has(key) ? Number(raw) : typeof raw === "string" ? raw.trim() : raw;
  }
  if (Object.keys(update).length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  if ("location_exempt" in update) update.location_exempt = update.location_exempt === true || update.location_exempt === "true";
  if (update.wfh_cut_percent != null && !(Number(update.wfh_cut_percent) >= 0 && Number(update.wfh_cut_percent) <= 100)) {
    return NextResponse.json({ error: "The work from home pay cut must be between 0 and 100%, or empty for the company setting" }, { status: 400 });
  }
  const ids = typeof update.pan_number === "string" || typeof update.aadhaar_number === "string"
    ? (await adminClient().from("hr_employees").select("pan_number,aadhaar_number").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle()).data
    : null;
  // Only new or changed numbers are checked, so older records can still be saved.
  if (typeof update.pan_number === "string" && update.pan_number.replace(/\s/g, "").toUpperCase() !== (ids?.pan_number ?? "")) {
    update.pan_number = update.pan_number.replace(/\s/g, "").toUpperCase();
    if (!panOk(update.pan_number as string)) return NextResponse.json({ error: "Check the PAN: it should look like ABCPE1234F (the 4th letter is P for a person)" }, { status: 400 });
  }
  if (typeof update.aadhaar_number === "string" && update.aadhaar_number.replace(/\s/g, "") !== (ids?.aadhaar_number ?? "").replace(/\s/g, "")) {
    update.aadhaar_number = update.aadhaar_number.replace(/\s/g, "");
    if (!aadhaarOk(update.aadhaar_number as string)) return NextResponse.json({ error: "Check the Aadhaar number: it is not a valid 12-digit Aadhaar" }, { status: 400 });
  }
  if (update.reporting_manager_id === id) {
    return NextResponse.json({ error: "An employee cannot report to themselves" }, { status: 400 });
  }
  for (const key of NUMERIC_FIELDS) {
    if (key in update && update[key] !== null && (!Number.isFinite(update[key]) || Number(update[key]) < 0)) {
      return NextResponse.json({ error: `Invalid ${key.replace(/_/g, " ")}` }, { status: 400 });
    }
  }
  if (update.probation_salary_basic != null && update.probation_salary_ctc != null && Number(update.probation_salary_basic) > Number(update.probation_salary_ctc))
    return NextResponse.json({ error: "Basic in probation can't be more than CTC in probation" }, { status: 400 });
  if (update.salary_basic != null && update.salary_ctc != null && Number(update.salary_basic) > Number(update.salary_ctc))
    return NextResponse.json({ error: "Basic can't be more than CTC" }, { status: 400 });
  if (update.employee_code === null) return NextResponse.json({ error: "Employee code is required" }, { status: 400 });

  const admin = adminClient();
  const changes:Record<string,{before:number;after:number}>={};
  const payFields=["salary_ctc","salary_basic","probation_salary_ctc","probation_salary_basic"].filter(key=>key in update);
  if(payFields.length){
    const {data:prior,error:readError}=await admin.from("hr_employees").select("salary_ctc,salary_basic,probation_salary_ctc,probation_salary_basic")
      .eq("id",id).eq("workspace_id",ctx.workspaceId).maybeSingle();
    if(readError || !prior) return NextResponse.json({error:"Could not verify previous salary"},{status:409});
    for(const key of payFields){
      const before=Number(prior[key as keyof typeof prior]??0), after=Number(update[key]);
      if(before!==after) changes[key]={before,after};
    }
  }
  // Referenced department/manager must belong to the same workspace.
  if (update.department_id) {
    const { data } = await admin.from("hr_departments").select("id").eq("id", update.department_id).eq("workspace_id", ctx.workspaceId).maybeSingle();
    if (!data) return NextResponse.json({ error: "Department not found" }, { status: 400 });
  }
  if (update.reporting_manager_id) {
    const { data } = await admin.from("hr_employees").select("id").eq("id", update.reporting_manager_id).eq("workspace_id", ctx.workspaceId).maybeSingle();
    if (!data) return NextResponse.json({ error: "Reporting manager not found" }, { status: 400 });
  }

  update.updated_at = new Date().toISOString();
  const { data, error } = await admin
    .from("hr_employees")
    .update(update)
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .select(EMPLOYEE_SELECT)
    .maybeSingle();
  if (error) {
    const msg = error.message.includes("duplicate") ? "Employee code already exists" : error.message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await writeAuditLog(admin, ctx.workspaceId, {
    entity_type: "employee", entity_id: id, action: "update",
    changes,
    description: Object.keys(changes).length ? "Salary revised" : `Updated ${Object.keys(update).filter(k=>k!=="updated_at").join(", ")}`,
    performed_by: ctx.userId,
  }).catch(() => {});
  // Staff hear when their pay changes; the new figure is on their HR profile.
  if (changes.salary_ctc || changes.salary_basic) {
    const { data: who } = await admin.from("hr_employees").select("user_id").eq("id", id).maybeSingle();
    if (who?.user_id && who.user_id !== ctx.userId) {
      await notifyUsers(admin, ctx.workspaceId, [who.user_id], {
        type: "hr_request", title: "Your salary was updated", body: "See the new figure on your HR profile.", entity_type: "my_hr_profile", entity_id: id,
      }).catch(() => {});
    }
  }

  return NextResponse.json({ employee: data });
}
