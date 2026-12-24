import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { isComingSoonApp } from "@/lib/rbac/modules";
import { getAuthContext, isHR, istToday, writeAuditLog } from "../../attendance/_lib/helpers";

function adminClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

// Marks an employee as having left: status "terminated" with today as the exit date.
// Their attendance, leave and payslips are kept, and their login is not touched
// (logins are switched off in User Management only). Setting the status back to
// Active in "Edit details" undoes it.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() { return cookieStore.getAll(); },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options)
              );
            } catch {}
          },
        },
      }
    );

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const supabaseAdmin = adminClient();

    const { data: callerProfile } = await supabaseAdmin
      .from("profiles")
      .select("role, workspace_id")
      .eq("user_id", user.id)
      .single();

    if (!callerProfile?.workspace_id || !["super_admin", "hr"].includes(callerProfile.role ?? "") || isComingSoonApp("hrms", callerProfile.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: employee, error: empFetchError } = await supabaseAdmin
      .from("hr_employees")
      .select("id, user_id, workspace_id")
      .eq("id", id)
      .single();

    if (empFetchError || !employee) {
      return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    }
    if (employee.workspace_id !== callerProfile.workspace_id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (employee.user_id === user.id) {
      return NextResponse.json({ error: "You cannot remove your own employee record" }, { status: 400 });
    }

    const { error: leftError } = await supabaseAdmin.from("hr_employees")
      .update({ status: "terminated", date_of_exit: istToday(), updated_at: new Date().toISOString() }).eq("id", id);
    if (leftError) return NextResponse.json({ error: leftError.message }, { status: 400 });

    await writeAuditLog(supabaseAdmin, callerProfile.workspace_id, {
      entity_type: "employee", entity_id: id, action: "marked_left", performed_by: user.id,
    }).catch(() => {});

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/hrms/employees/[id] error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// ── Full employee record (incl. salary, statutory & bank details) ─────────────
// HR/super_admin can read and edit anyone; an employee can read only their own record.

const EMPLOYEE_SELECT =
  "*, hr_departments!department_id(id, name), manager:hr_employees!reporting_manager_id(id, employee_code, full_name, profiles(full_name)), full_name, profiles(full_name, avatar_url, role)";

const EDITABLE_FIELDS = [
  "employee_code", "attendance_number", "designation", "department_id", "reporting_manager_id", "employment_type", "time_type", "location_exempt", "status",
  "date_of_joining", "probation_end_date", "date_of_exit", "work_location", "notice_period_days",
  "date_of_birth", "gender", "phone", "personal_email", "blood_group", "marital_status",
  "current_address", "permanent_address",
  "salary_ctc", "salary_basic", "wfh_cut_percent", "pan_number", "aadhaar_number", "uan_number",
  "bank_name", "bank_ifsc", "bank_account_number",
  "emergency_contact_name", "emergency_contact_phone", "emergency_contact_relation",
];
/** Salary details people add themselves, once. After that only HR can change them. */
const SELF_FILL: Record<string, { label: string; ok: RegExp }> = {
  pan_number: { label: "PAN", ok: /^[A-Z]{5}\d{4}[A-Z]$/ },
  uan_number: { label: "UAN", ok: /^\d{12}$/ },
  bank_name: { label: "bank name", ok: /^.{2,80}$/ },
  bank_ifsc: { label: "IFSC code", ok: /^[A-Z]{4}0[A-Z0-9]{6}$/ },
  bank_account_number: { label: "account number", ok: /^\d{8,18}$/ },
};
const NUMERIC_FIELDS = new Set(["salary_ctc", "salary_basic", "notice_period_days"]);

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
  return NextResponse.json({ employee: data, canEdit: isHR(ctx.role), canFill: !isHR(ctx.role) });
}

async function selfFill(id: string, workspaceId: string, userId: string, body: Record<string, unknown>) {
  const admin = adminClient();
  const { data: mine } = await admin.from("hr_employees").select("*").eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
  if (!mine) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const update: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(body)) {
    const rule = Object.hasOwn(SELF_FILL, key) ? SELF_FILL[key] : null;
    if (!rule) return NextResponse.json({ error: "Only HR can change this" }, { status: 403 });
    if (mine[key]) return NextResponse.json({ error: `Your ${rule.label} is already saved. Ask HR to change it.` }, { status: 403 });
    const text = String(raw ?? "").trim();
    const value = key === "bank_name" ? text : text.replace(/\s/g, "").toUpperCase();
    if (!rule.ok.test(value)) return NextResponse.json({ error: `Check the ${rule.label}: it doesn't look right` }, { status: 400 });
    update[key] = value;
  }
  if (!Object.keys(update).length) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  const { error } = await admin.from("hr_employees").update({ ...update, updated_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", workspaceId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await writeAuditLog(admin, workspaceId, {
    entity_type: "employee", entity_id: id, action: "update",
    description: `Added their own ${Object.keys(update).map((k) => SELF_FILL[k].label).join(", ")}`, performed_by: userId,
  }).catch(() => {});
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
    if (raw === "" || raw === undefined || raw === null) update[key] = NUMERIC_FIELDS.has(key) ? 0 : null;
    else update[key] = NUMERIC_FIELDS.has(key) ? Number(raw) : typeof raw === "string" ? raw.trim() : raw;
  }
  if (Object.keys(update).length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  if ("location_exempt" in update) update.location_exempt = update.location_exempt === true || update.location_exempt === "true";
  if (update.wfh_cut_percent != null && !(Number(update.wfh_cut_percent) >= 0 && Number(update.wfh_cut_percent) <= 100)) {
    return NextResponse.json({ error: "The work from home pay cut must be between 0 and 100%, or empty for the company setting" }, { status: 400 });
  }
  if (update.reporting_manager_id === id) {
    return NextResponse.json({ error: "An employee cannot report to themselves" }, { status: 400 });
  }
  for (const key of NUMERIC_FIELDS) {
    if (key in update && (!Number.isFinite(update[key]) || Number(update[key]) < 0)) {
      return NextResponse.json({ error: `Invalid ${key.replace(/_/g, " ")}` }, { status: 400 });
    }
  }
  if (update.employee_code === null) return NextResponse.json({ error: "Employee code is required" }, { status: 400 });

  const admin = adminClient();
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
    description: `Updated ${Object.keys(update).filter((k) => k !== "updated_at").join(", ")}`,
    performed_by: ctx.userId,
  }).catch(() => {});

  return NextResponse.json({ employee: data });
}
