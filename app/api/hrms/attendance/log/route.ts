import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isValidDateString, istToday } from "../_lib/helpers";
import { buildDays } from "../_lib/days";
import { canSeeEmployee } from "../_lib/who";

/** GET ?employee_id=&from=&to=: one person's days (default: the last 30), newest first. */
export async function GET(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = request.nextUrl.searchParams;
  const id = sp.get("employee_id") ?? ctx.employeeId;
  if (!id) return NextResponse.json({ error: "No employee record linked to this account" }, { status: 404 });
  const today = istToday();
  const back = new Date(today + "T00:00:00Z"); back.setUTCDate(back.getUTCDate() - 29);
  const from = sp.get("from") ?? back.toISOString().slice(0, 10);
  let to = sp.get("to") ?? today;
  if (!isValidDateString(from) || !isValidDateString(to) || from > to) return NextResponse.json({ error: "Invalid dates" }, { status: 400 });
  if (to > today) to = today;
  if ((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000 > 92) return NextResponse.json({ error: "Up to three months at a time" }, { status: 400 });
  const db = adminClient();
  const emp = await canSeeEmployee(db, ctx, id);
  if (!emp) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const days = (await buildDays(db, ctx.workspaceId, [emp], from, to)).get(emp.id) ?? [];
  return NextResponse.json({ employee_id: emp.id, from, to, days: days.reverse() }, { headers: { "Cache-Control": "private, no-store" } });
}
