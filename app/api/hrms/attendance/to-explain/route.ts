import { NextResponse } from "next/server";
import { isComingSoonApp } from "@/lib/rbac/modules";
import type { UserRole } from "@/types";
import { adminClient, getAuthContext, getCycleRules, isMonthClosed, istToday } from "../_lib/helpers";
import { cycleOf } from "@/lib/hrms/cycle";

/**
 * GET (staff): the signed-in person's days in the current pay cycle that still need something from them.
 * - "reason": late, half day, or absent after coming in. Gone once a reason is sent (or they accept it) or the day is excused.
 * - "no_out": checked in but never checked out (before today). Gone once a correction is asked for or they accept it.
 * Only days whose payroll is still open. Empty for the CEOs and people without timings.
 */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.employeeId || ctx.isHead || isComingSoonApp("hrms", ctx.role as UserRole, ctx.userId)) return NextResponse.json({ items: [] });
  const admin = adminClient();
  const today = istToday();
  const cycle = cycleOf(today, (await getCycleRules(admin, ctx.workspaceId)).startDay);
  const { data: rows, error } = await admin.from("hr_attendance")
    .select("id, date, status, check_in, check_out, staff_reason, excused_at")
    .eq("workspace_id", ctx.workspaceId).eq("employee_id", ctx.employeeId).not("check_in", "is", null)
    .gte("date", cycle.from).lte("date", today).order("date", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  type Row = NonNullable<typeof rows>[number];
  const picked = (rows ?? []).flatMap((r): { r: Row; date: string; kind: "reason" | "no_out" }[] => {
    const date = String(r.date).slice(0, 10);
    if (!r.check_out && date < today) return [{ r, date, kind: "no_out" }];
    if (r.check_out && !r.excused_at && ["late", "half_day", "absent"].includes(r.status)) return [{ r, date, kind: "reason" }];
    return [];
  });
  if (!picked.length) return NextResponse.json({ items: [] });

  const dates = picked.map((p) => p.date);
  const { data: asked } = await admin.from("hr_attendance_corrections").select("date, status, created_at")
    .eq("employee_id", ctx.employeeId).in("date", dates).neq("status", "cancelled").order("created_at", { ascending: false });

  const closed = new Map<string, boolean>();
  const items = [];
  for (const { r, date, kind } of picked) {
    const month = date.slice(0, 7);
    if (!closed.has(month)) closed.set(month, await isMonthClosed(admin, ctx.workspaceId, date));
    if (closed.get(month)) continue;
    const correction = (asked ?? []).find((a) => String(a.date).slice(0, 10) === date)?.status ?? null;
    // Sent to Ritesh (a reason, a correction, or accepted as their fault): off the list.
    if (r.staff_reason || r.excused_at || correction) continue;
    items.push({ id: r.id, date, kind, status: r.status, check_in: r.check_in, check_out: r.check_out });
  }
  return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}
