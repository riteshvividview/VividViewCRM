import { NextResponse } from "next/server";
import { isComingSoonApp } from "@/lib/rbac/modules";
import type { UserRole } from "@/types";
import { adminClient, getAuthContext, getCycleRules, istToday } from "../_lib/helpers";
import { leaveTime } from "../_lib/notices";
import { punchSource, sourceLabel } from "@/lib/hrms/punch-source";
import { notifyUsers } from "../_lib/notifications";
import { cycleOf } from "@/lib/hrms/cycle";
import { ensureYearBalances, readBalances } from "../../leaves/_lib";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Called by the app every minute while it is open. Returns today's clock-in/out for the big popups
 * (logged in, logged out, time to go home), and sends the "new leave this month" notice once a cycle.
 * There is no background job on this hosting plan, so notices arrive the next time the app is open.
 */
export async function POST() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.employeeId || ctx.isHead || isComingSoonApp("hrms", ctx.role as UserRole, ctx.userId)) return NextResponse.json({ ok: true });
  const admin = adminClient();
  const today = istToday();
  const sent: string[] = [];
  const popup = await todayPopup(admin, ctx.workspaceId, ctx.employeeId, today).catch(() => null);

  const rules = await getCycleRules(admin, ctx.workspaceId);
  const c = cycleOf(today, rules.startDay);
  const key = `${c.year}-${String(c.month).padStart(2, "0")}`;
  const { data: emp } = await admin.from("hr_employees").select("leave_notified_cycle, employment_type, status").eq("id", ctx.employeeId).maybeSingle();
  if (emp && emp.leave_notified_cycle !== key && emp.employment_type !== "freelancer" && ["active", "on_notice"].includes(emp.status)) {
    // Claim this cycle first so two open tabs never send it twice.
    let claim = admin.from("hr_employees").update({ leave_notified_cycle: key }).eq("id", ctx.employeeId);
    claim = emp.leave_notified_cycle ? claim.eq("leave_notified_cycle", emp.leave_notified_cycle) : claim.is("leave_notified_cycle", null);
    const { data: won } = await claim.select("id").maybeSingle();
    if (won) {
      const { data: types } = await admin.from("hr_leave_types").select("id, accrual_type").eq("workspace_id", ctx.workspaceId);
      const accrual = new Map((types ?? []).map((t) => [t.id, t.accrual_type as string | null]));
      const added: string[] = [];
      // The new year's Paid and Floater Leave rows are made the first time anyone looks; make them now.
      await ensureYearBalances(admin, ctx.workspaceId, today, [ctx.employeeId]);
      for (const b of await readBalances(admin, ctx.workspaceId, today, [ctx.employeeId])) {
        if (!b.is_paid || b.earned <= 0) continue;
        const a = accrual.get(b.leave_type_id);
        const fresh = a === "per_cycle" ? b.earned
          : a === "quarterly_accrual" ? (c.month % 3 === 1 ? b.total / 4 : 0)
          : a === "monthly_accrual" ? b.total / 12
          : c.month === 1 ? b.total : 0;
        const n = Math.round(fresh * 2) / 2;
        if (n > 0) added.push(`${b.name} ${n}${a === "quarterly_accrual" ? " (for 3 months)" : ""}`);
      }
      if (added.length) {
        await notifyUsers(admin, ctx.workspaceId, [ctx.userId], {
          type: "leave_decision", title: `Your leave for ${MONTHS[c.month - 1]} is here`,
          body: `New this month: ${added.join(", ")}. See your balance in Leaves.`,
          entity_type: "leave_balance",
        }).catch(() => {});
        sent.push("leave");
      }
    }
  }
  return NextResponse.json({ ok: true, sent, popup });
}

/** Today's clock-in and clock-out, for the big popups at the top (shown once each by the app). */
async function todayPopup(admin: ReturnType<typeof adminClient>, workspaceId: string, employeeId: string, today: string) {
  const { data: a } = await admin.from("hr_attendance").select("id, check_in, check_out, shift_id, source, check_in_source, check_out_source")
    .eq("employee_id", employeeId).eq("date", today).maybeSingle();
  if (!a?.check_in) return null;
  const t = await leaveTime(admin, workspaceId, employeeId, today, a.check_in, a.shift_id);
  return {
    id: a.id,
    check_in: a.check_in, in_via: sourceLabel(punchSource(a, "in")),
    leave_at: t.at.toISOString(), half_day: t.halfDay, full_day_at: t.fullDay.toISOString(),
    check_out: a.check_out, out_via: a.check_out ? sourceLabel(punchSource(a, "out")) : null,
    go_home: !a.check_out && Date.now() >= t.at.getTime(),
  };
}
