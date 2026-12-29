import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isValidDateString } from "../_lib/helpers";
import { buildDays, istDayRange } from "../_lib/days";
import { canSeeEmployee } from "../_lib/who";
import { findGaps, getLocationRules, type Ping } from "@/lib/hrms/location";

/** GET ?employee_id=&date=: one day in full, with every location check, for the day map. */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = request.nextUrl.searchParams;
  const id = sp.get("employee_id") ?? ctx.employeeId, date = sp.get("date") ?? "";
  if (!id || !isValidDateString(date)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const db = adminClient();
  const emp = await canSeeEmployee(db, ctx, id);
  if (!emp) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [start, end] = istDayRange(date);
  const [days, pings, offices, rules] = await Promise.all([
    buildDays(db, ctx.workspaceId, [{ ...emp, date_of_joining: null, date_of_exit: null }], date, date),
    db.from("hr_location_pings").select("at, latitude, longitude, accuracy, error, flags, kind")
      .eq("workspace_id", ctx.workspaceId).eq("employee_id", emp.id).gte("at", start).lt("at", end).order("at"),
    db.from("hr_office_locations").select("id, name, latitude, longitude, radius_meters").eq("workspace_id", ctx.workspaceId),
    getLocationRules(db, ctx.workspaceId),
  ]);
  const day = days.get(emp.id)?.[0] ?? null;
  const list = (pings.data ?? []) as Ping[];
  const gaps = day?.check_in && list.length ? findGaps(list, day.check_in, day.check_out ?? new Date(Math.min(Date.now(), new Date(end).getTime())).toISOString(), rules.interval_minutes) : [];
  const p = (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles) as { full_name?: string } | null;
  return NextResponse.json({
    employee: { id: emp.id, name: p?.full_name || emp.full_name || emp.employee_code, code: emp.employee_code, designation: emp.designation },
    date, day, pings: list, gaps, offices: offices.data ?? [], interval_minutes: rules.interval_minutes,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
