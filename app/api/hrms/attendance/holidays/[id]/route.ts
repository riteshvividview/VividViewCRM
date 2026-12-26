import {calendarLock} from "../../_lib/payroll-lock";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../_lib/helpers";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const admin = adminClient();

  const { data: holiday } = await admin.from("hr_holidays").select("id,date,holiday_type").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!holiday) return NextResponse.json({ error: "Holiday not found" }, { status: 404 });

  if(holiday.holiday_type!=="optional"){const blocked=await calendarLock(admin,ctx.workspaceId,holiday.date);if(blocked)return blocked;}
  const { error } = await admin.from("hr_holidays").delete().eq("id", id).eq("workspace_id",ctx.workspaceId).eq("date",holiday.date).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ success: true });
}
