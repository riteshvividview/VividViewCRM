import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, istToday } from "../../_lib/helpers";
import { APP_SOURCES, findGaps, getLocationRules, locationExempt, type Ping } from "@/lib/hrms/location";

/** GET ?date=YYYY-MM-DD: for each person who clocked in from the app that day, their location checks, missed checks and warnings. */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Only HR or the CEO can see location checks" }, { status: 403 });
  const date = request.nextUrl.searchParams.get("date") ?? istToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Bad date" }, { status: 400 });

  const admin = adminClient();
  const rules = await getLocationRules(admin, ctx.workspaceId);
  const { data: att, error } = await admin.from("hr_attendance")
    .select("id, employee_id, check_in, check_out, source, work_mode, employee:hr_employees!employee_id(id, employee_code, full_name, time_type, employment_type, location_exempt, profiles(full_name))")
    .eq("workspace_id", ctx.workspaceId).eq("date", date).not("check_in", "is", null).in("source", APP_SOURCES);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  type Emp = { id: string; employee_code: string | null; full_name: string | null; time_type: string | null; employment_type: string | null; location_exempt: boolean | null; profiles: { full_name?: string } | { full_name?: string }[] | null };
  const rows = (att ?? []).filter((a) => !locationExempt(a.employee as unknown as Emp));
  const ids = rows.map((a) => a.id);
  const { data: pings } = ids.length
    ? await admin.from("hr_location_pings").select("attendance_id, at, latitude, longitude, accuracy, error, flags, kind").in("attendance_id", ids).order("at")
    : { data: [] as (Ping & { attendance_id: string })[] };
  const now = new Date().toISOString();

  const people = rows.map((a) => {
    const e = a.employee as unknown as Emp;
    const p = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles)?.full_name ?? e.full_name ?? "Unknown";
    const mine = ((pings ?? []) as (Ping & { attendance_id: string })[]).filter((x) => x.attendance_id === a.id);
    const end = a.check_out ?? (date === istToday() ? now : a.check_in);
    const gaps = findGaps(mine, a.check_in, end, rules.interval_minutes);
    return {
      employee_id: e.id, name: p, code: e.employee_code, work_mode: a.work_mode,
      check_in: a.check_in, check_out: a.check_out,
      checks: mine.filter((x) => !x.error).length,
      failed: mine.filter((x) => x.error).map((x) => ({ at: x.at, error: x.error })),
      flags: mine.filter((x) => x.flags?.length).map((x) => ({ at: x.at, flags: x.flags })),
      gaps,
      missed_minutes: gaps.reduce((s, g) => s + g.minutes, 0),
      pings: mine.filter((x) => !x.error).map((x) => ({ at: x.at, latitude: x.latitude, longitude: x.longitude, accuracy: x.accuracy, flags: x.flags, kind: x.kind })),
    };
  }).sort((a, b) => b.missed_minutes - a.missed_minutes || a.name.localeCompare(b.name));

  return NextResponse.json({ date, rules, people });
}
