import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, istToday } from "../../_lib/helpers";

/** GET ?date=YYYY-MM-DD: every fingerprint scan that day (IST): who and when, newest first. */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const date = request.nextUrl.searchParams.get("date") ?? istToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Bad date" }, { status: 400 });

  const admin = adminClient();
  // The IST day as a UTC range.
  const from = new Date(`${date}T00:00:00+05:30`).toISOString();
  const to = new Date(`${date}T23:59:59.999+05:30`).toISOString();
  const [scans, emps] = await Promise.all([
    admin.from("hr_biometric_punches").select("id, pin, punched_at, created_at").eq("workspace_id", ctx.workspaceId)
      .gte("punched_at", from).lte("punched_at", to).order("punched_at", { ascending: true }).limit(2000),
    admin.from("hr_employees").select("id, employee_code, attendance_number, designation, full_name, profiles(full_name)").eq("workspace_id", ctx.workspaceId).not("attendance_number", "is", null),
  ]);
  if (scans.error) return NextResponse.json({ error: scans.error.message }, { status: 400 });

  type Emp = { id: string; employee_code: string | null; attendance_number: string | number; designation: string | null; full_name: string | null; profiles: { full_name?: string } | { full_name?: string }[] | null };
  const byPin = new Map<string, Emp>();
  for (const e of (emps.data ?? []) as unknown as Emp[]) byPin.set(String(e.attendance_number).trim(), e);

  // First scan of the day is the clock-in, the last (if more than one) the clock-out.
  const count = new Map<string, number>(), seen = new Map<string, number>();
  for (const s of scans.data ?? []) count.set(String(s.pin), (count.get(String(s.pin)) ?? 0) + 1);
  const rows = (scans.data ?? []).map((s) => {
    const pin = String(s.pin), e = byPin.get(pin.trim());
    const n = (seen.get(pin) ?? 0) + 1; seen.set(pin, n);
    const total = count.get(pin) ?? 1;
    return {
      id: s.id, at: s.punched_at, received_at: s.created_at, pin,
      name: e ? (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles)?.full_name ?? e.full_name ?? "Unknown" : null,
      code: e?.employee_code ?? null, designation: e?.designation ?? null, employee_id: e?.id ?? null,
      kind: n === 1 ? "in" : n === total ? "out" : "scan",
    };
  }).reverse();
  return NextResponse.json({ date, scans: rows });
}
