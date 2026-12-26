import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/app/api/hrms/attendance/_lib/helpers";

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** The signed-in person's own digital ID card. Not shown to the CEOs. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  const { data: profile } = await admin.from("profiles").select("workspace_id, disabled, full_name, avatar_url").eq("user_id", user.id).maybeSingle();
  if (!profile?.workspace_id || profile.disabled) return NextResponse.json({ available: false });
  const { data: e } = await admin.from("hr_employees")
    .select("employee_code, full_name, designation, date_of_joining, date_of_birth, blood_group, phone, emergency_contact_name, emergency_contact_phone, status, time_type, employment_type, hr_departments!department_id(name)")
    .eq("workspace_id", profile.workspace_id).eq("user_id", user.id).maybeSingle();
  const { data: ws } = await admin.from("workspaces").select("name").eq("id", profile.workspace_id).maybeSingle();
  if (!e || !["active", "on_notice", "probation"].includes(e.status)) return NextResponse.json({ available: false });
  const ceo = e.time_type === "no_timings" || /\b(ceo|founder|co-founder|director)\b/i.test(e.designation ?? "");
  if (ceo) return NextResponse.json({ available: false });
  if (!e.designation || !e.date_of_joining) return NextResponse.json({ available: false, pending: true });
  return NextResponse.json({
    available: true,
    card: {
      name: e.full_name || profile.full_name,
      code: e.employee_code,
      designation: e.designation,
      department: one(e.hr_departments as { name: string } | { name: string }[] | null)?.name ?? null,
      company: ws?.name ?? "Vivid View",
      joined: e.date_of_joining,
      dob: e.date_of_birth,
      blood: e.blood_group,
      phone: e.phone,
      emergency: e.emergency_contact_phone ? `${e.emergency_contact_name ?? ""} ${e.emergency_contact_phone}`.trim() : null,
      type: e.employment_type,
      photo: profile.avatar_url,
      email: user.email,
    },
  });
}
