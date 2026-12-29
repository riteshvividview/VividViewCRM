import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient, getAuthContext, istToday, writeAuditLog } from "../_lib/helpers";
import { APP_SOURCES, flagsFor, getLocationRules, locationExempt, readLocationRules, type Ping } from "@/lib/hrms/location";

/** Who I am for location checks: do the rules apply to me, and am I clocked in from the app right now? */
async function myState(admin: SupabaseClient, workspaceId: string, employeeId: string | null) {
  const rules = await getLocationRules(admin, workspaceId);
  if (!rules.enabled || !employeeId) return { rules, applies: false, tracking: false, attendance: null, last: null as Ping | null };
  const { data: emp } = await admin.from("hr_employees").select("time_type, employment_type, location_exempt").eq("id", employeeId).maybeSingle();
  if (locationExempt(emp)) return { rules, applies: false, tracking: false, attendance: null, last: null as Ping | null };
  const { data: att } = await admin.from("hr_attendance").select("id, check_in, check_out, source").eq("employee_id", employeeId).eq("date", istToday()).maybeSingle();
  // Scanner days are in the office, so only days started from the app are checked.
  const tracking = !!att?.check_in && !att.check_out && APP_SOURCES.includes(att.source ?? "");
  const { data: last } = await admin.from("hr_location_pings").select("at, latitude, longitude, accuracy, error, flags, kind")
    .eq("employee_id", employeeId).order("at", { ascending: false }).limit(1).maybeSingle();
  return { rules, applies: true, tracking, attendance: att, last: (last as Ping | null) ?? null };
}

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const s = await myState(adminClient(), ctx.workspaceId, ctx.employeeId);
  return NextResponse.json({
    rules: s.rules, applies: s.applies, tracking: s.tracking,
    last_at: s.last?.at ?? null,
    canManage: ctx.role === "super_admin",
  });
}

/** Good locations closer together than this are not saved twice. */
const MIN_GAP_MS = 5 * 60_000;

/** POST { latitude, longitude, accuracy } or { error: "denied" | "unavailable" | "timeout" }: one location check. */
export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  const s = await myState(admin, ctx.workspaceId, ctx.employeeId);
  if (!s.applies || !s.tracking || !s.attendance) return NextResponse.json({ ok: true, skipped: "not_tracking" });

  const now = new Date();
  const body = await request.json().catch(() => ({}));
  const lat = Number(body.latitude), lng = Number(body.longitude);
  const hasLoc = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  // Good locations: at most one every 5 minutes (opening the app again, several tabs). Location coming back
  // after being off is always saved, so the moment it was turned on again is on record.
  if (hasLoc && s.last && !s.last.error && now.getTime() - new Date(s.last.at).getTime() < MIN_GAP_MS) {
    return NextResponse.json({ ok: true, skipped: "too_soon", next_in_minutes: s.rules.interval_minutes });
  }
  const row: Record<string, unknown> = {
    workspace_id: ctx.workspaceId, employee_id: ctx.employeeId, attendance_id: s.attendance.id, at: now.toISOString(), kind: "check",
  };
  if (hasLoc) {
    const accuracy = Number.isFinite(Number(body.accuracy)) ? Number(body.accuracy) : null;
    const { data: prev } = await admin.from("hr_location_pings").select("at, latitude, longitude, accuracy, error, flags, kind")
      .eq("employee_id", ctx.employeeId!).is("error", null).order("at", { ascending: false }).limit(1).maybeSingle();
    Object.assign(row, { latitude: lat, longitude: lng, accuracy, flags: flagsFor({ latitude: lat, longitude: lng, accuracy }, now, (prev as Ping | null) ?? null) });
  } else {
    const err = ["denied", "unavailable", "timeout"].includes(body.error) ? body.error : "unavailable";
    // Location turned off is saved at once; while it stays off, once per interval, so the log isn't flooded.
    if (s.last?.error && now.getTime() - new Date(s.last.at).getTime() < s.rules.interval_minutes * 60_000) return NextResponse.json({ ok: true, skipped: "too_soon" });
    row.error = err;
  }
  const { error } = await admin.from("hr_location_pings").insert(row);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, next_in_minutes: s.rules.interval_minutes });
}

/** PUT { enabled, interval_minutes, require_to_open }: the CEO's rules. */
export async function PUT(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return NextResponse.json({ error: "Only a super admin can change location checks" }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  const interval = Number(body.interval_minutes);
  if (body.interval_minutes !== undefined && !(Number.isInteger(interval) && interval >= 5 && interval <= 240)) {
    return NextResponse.json({ error: "Checks can be every 5 to 240 minutes" }, { status: 400 });
  }
  const admin = adminClient();
  const rules = readLocationRules({ ...(await getLocationRules(admin, ctx.workspaceId)), ...body });
  const { error } = await admin.from("hr_settings").upsert(
    { workspace_id: ctx.workspaceId, location_rules: rules, updated_by: ctx.userId, updated_at: new Date().toISOString() },
    { onConflict: "workspace_id" },
  );
  if (error) {
    const missing = /location_rules|hr_settings/.test(error.message);
    return NextResponse.json({ error: missing ? "Run RUN-ME-76-location-checks.sql in Supabase first." : error.message }, { status: 400 });
  }
  await writeAuditLog(admin, ctx.workspaceId, {
    entity_type: "hrms_settings", action: "update",
    description: `Location checks ${rules.enabled ? `on, every ${rules.interval_minutes} minutes${rules.require_to_open ? ", needed to open HRMS" : ""}` : "off"}`,
    performed_by: ctx.userId,
  }).catch(() => {});
  return NextResponse.json({ rules });
}

