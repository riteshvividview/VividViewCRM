import { stageInfo } from "@/lib/hrms/stages";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { isComingSoonApp } from "@/lib/rbac/modules";

function adminClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

export async function POST(request: NextRequest) {
  try {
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
      .select("role, workspace_id, disabled")
      .eq("user_id", user.id)
      .single();

    if (!callerProfile?.workspace_id || callerProfile.disabled || !["super_admin", "hr"].includes(callerProfile.role ?? "") || isComingSoonApp("hrms", callerProfile.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const full_name: string = body.full_name?.trim() ?? "";
    const email: string = body.email?.trim().toLowerCase() ?? "";
    const employee_code: string = body.employee_code?.trim().toUpperCase() ?? "";
    const designation: string = body.designation?.trim() ?? "";
    const date_of_joining: string = body.date_of_joining ?? "";

    if (!full_name) return NextResponse.json({ error: "Full name is required" }, { status: 400 });
    if (!email) return NextResponse.json({ error: "Email is required" }, { status: 400 });
    if (!employee_code) return NextResponse.json({ error: "Employee code is required" }, { status: 400 });
    if (!designation) return NextResponse.json({ error: "Designation is required" }, { status: 400 });
    if (!date_of_joining) return NextResponse.json({ error: "Date of joining is required" }, { status: 400 });

    const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name },
      // No password: they activate it themselves (emailed code) or use Google.
      app_metadata: { invite_pending: true },
    });

    if (createError || !newUser?.user) {
      const msg = createError?.message ?? "Failed to create user account";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const { error: profileError } = await supabaseAdmin.from("profiles").upsert({
      user_id: newUser.user.id,
      full_name,
      role: "employee",
      workspace_id: callerProfile.workspace_id,
    }, { onConflict: "user_id" });

    if (profileError) {
      await supabaseAdmin.auth.admin.deleteUser(newUser.user.id);
      return NextResponse.json({ error: profileError.message }, { status: 400 });
    }

    const { data: newEmployee, error: empError } = await supabaseAdmin.from("hr_employees").insert({
      workspace_id: callerProfile.workspace_id,
      user_id: newUser.user.id,
      employee_code,
      designation,
      department_id: body.department_id || null,
      employment_type: stageInfo(body.stage)?.employment_type ?? (body.employment_type || "full_time"),
      in_probation: stageInfo(body.stage)?.in_probation ?? !!body.probation_end_date,
      date_of_joining,
      salary_ctc: body.salary_ctc ? Number(body.salary_ctc) : 0,
      salary_basic: body.salary_basic ? Number(body.salary_basic) : 0,
      probation_end_date: body.probation_end_date || null,
      probation_salary_ctc: Number(body.probation_salary_ctc) > 0 ? Number(body.probation_salary_ctc) : null,
      probation_salary_basic: Number(body.probation_salary_basic) > 0 ? Number(body.probation_salary_basic) : null,
      status: body.status || "active",
      reporting_manager_id: body.reporting_manager_id || null,
      work_location: ["office", "remote", "hybrid"].includes(body.work_location) ? body.work_location : "office",
      phone: body.phone?.trim() || null,
      date_of_birth: body.date_of_birth || null,
      gender: body.gender || null,
      emergency_contact_name: body.emergency_contact_name?.trim() || null,
      emergency_contact_phone: body.emergency_contact_phone?.trim() || null,
      emergency_contact_relation: body.emergency_contact_relation?.trim() || null,
    }).select("id").single();

    if (empError) {
      await supabaseAdmin.from("profiles").delete().eq("user_id", newUser.user.id);
      await supabaseAdmin.auth.admin.deleteUser(newUser.user.id);
      const msg = empError.message.includes("duplicate") ? "Employee code already exists" : empError.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    // Nothing is emailed: they activate the account themselves from the sign-in page.

    return NextResponse.json({ success: true, id: newEmployee.id });
  } catch (err) {
    console.error("POST /api/hrms/employees error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * GET: probation details for the Employees list (signed-in users can't read these columns directly).
 * HR roles only; the list itself is loaded in the browser as before.
 */
export async function GET() {
  const { getAuthContext, isHR } = await import("../attendance/_lib/helpers");
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const out: { id: string; in_probation: boolean | null; probation_end_date: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await adminClient().from("hr_employees").select("id, in_probation, probation_end_date")
      .eq("workspace_id", ctx.workspaceId).order("id").range(from, from + 999);
    if (error) return NextResponse.json({ error: "Could not load" }, { status: 500 });
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return NextResponse.json({ items: out }, { headers: { "Cache-Control": "private, no-store" } });
}
