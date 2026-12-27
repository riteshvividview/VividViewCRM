import { NextResponse } from "next/server";
import { adminClient, getAuthContext, isHR, istToday } from "../../_lib/helpers";
import { syncHolidayFeed } from "@/lib/hrms/holiday-feed";

/** POST: check the public holiday calendar now ("Refresh from calendar"). */
export async function POST() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const r = await syncHolidayFeed(adminClient(), ctx.workspaceId, istToday(), true);
  if (r.error) return NextResponse.json({ error: `Could not reach the holiday calendar: ${r.error}` }, { status: 502 });
  return NextResponse.json({ added: r.added });
}
