import {calendarLock} from "../../_lib/payroll-lock";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, isValidDateString } from "../../_lib/helpers";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const admin = adminClient();

  const { data: holiday } = await admin.from("hr_holidays").select("id,date,holiday_type,source_uid").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!holiday) return NextResponse.json({ error: "Holiday not found" }, { status: 404 });

  if(holiday.holiday_type!=="optional"){const blocked=await calendarLock(admin,ctx.workspaceId,holiday.date);if(blocked)return blocked;}
  const { error } = await admin.from("hr_holidays").delete().eq("id", id).eq("workspace_id",ctx.workspaceId).eq("date",holiday.date).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  // Came from the holiday calendar: remember it so the sync doesn't add it back.
  if (holiday.source_uid) await admin.from("hr_holiday_dismissed").upsert({ workspace_id: ctx.workspaceId, source_uid: holiday.source_uid }, { onConflict: "workspace_id,source_uid", ignoreDuplicates: true });
  return NextResponse.json({ success: true });
}

/** PATCH { name?, date?, holiday_type? }: change a holiday (e.g. make a calendar one a Company holiday). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const admin = adminClient();
  const body = await request.json().catch(() => ({}));
  const { data: h } = await admin.from("hr_holidays").select("id,date,holiday_type").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!h) return NextResponse.json({ error: "Holiday not found" }, { status: 404 });

  const patch: Record<string, unknown> = {};
  if (typeof body.name === "string") { if (!body.name.trim()) return NextResponse.json({ error: "Holiday name is required" }, { status: 400 }); patch.name = body.name.trim(); }
  if (body.date !== undefined) { if (!isValidDateString(body.date)) return NextResponse.json({ error: "Invalid date" }, { status: 400 }); patch.date = body.date; patch.tentative = false; }
  if (body.holiday_type !== undefined) {
    if (!["national", "regional", "company", "optional"].includes(body.holiday_type)) return NextResponse.json({ error: "Invalid type" }, { status: 400 });
    patch.holiday_type = body.holiday_type;
  }
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  // A day off that counts for pay can't change inside a month whose payroll is locked.
  const newType = (patch.holiday_type as string | undefined) ?? h.holiday_type;
  const newDate = (patch.date as string | undefined) ?? h.date;
  for (const [type, date] of [[h.holiday_type, h.date], [newType, newDate]]) {
    if (type !== "optional" && (patch.date !== undefined || patch.holiday_type !== undefined)) {
      const blocked = await calendarLock(admin, ctx.workspaceId, date);
      if (blocked) return blocked;
    }
  }
  const { data, error } = await admin.from("hr_holidays").update(patch).eq("id", id).eq("workspace_id", ctx.workspaceId).select("*").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ holiday: data });
}
