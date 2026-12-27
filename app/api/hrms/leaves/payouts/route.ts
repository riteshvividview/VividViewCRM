import { NOT_FREELANCER } from "@/lib/hrms/people";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cycleOf, nextDay } from "@/lib/hrms/cycle";
import { adminClient, getAuthContext, getCycleRules, isHR, istToday, writeAuditLog, type AuthContext } from "../../attendance/_lib/helpers";
import { dayRate, leaveStart, leaveYear, leftAtYearEnd } from "../_lib";
import { loadSettings } from "../../payroll/_lib/engine";

/** People who left within this many days still show, so nothing owed is missed (the CEO can mark it already paid). */
const EXIT_WINDOW_DAYS = 365;
/** The first leave year whose unused days are paid out at year end. */
const FIRST_YEAR_END_PAYOUT = 2027;

interface Due { employee_id: string; leave_type_id: string; year: number; name: string; leave: string; why: "year_end" | "leaving"; exit: string | null; days: number; amount: number }
const keyOf = (d: { employee_id: string; leave_type_id: string; year: number }) => `${d.employee_id}|${d.leave_type_id}|${d.year}`;

/** Unused days that should be paid: last year's, and those of people who are leaving. */
async function due(admin: SupabaseClient, workspaceId: string): Promise<Due[]> {
  const today = istToday();
  const [rules, { data: types }, pay] = await Promise.all([
    getCycleRules(admin, workspaceId),
    admin.from("hr_leave_types").select("*").eq("workspace_id", workspaceId).eq("encashable", true),
    loadSettings(admin, workspaceId),
  ]);
  const use = (types ?? []).filter((t) => t.is_active !== false && t.accrual_type !== "per_cycle");
  if (!use.length) return [];
  const year = cycleOf(today, rules.startDay).year;
  const [{ data: emps }, { data: rows }, { data: done }] = await Promise.all([
    admin.from("hr_employees").select("id, employee_code, full_name, status, salary_ctc, salary_basic, date_of_joining, probation_end_date, date_of_exit, profiles(full_name)").eq("workspace_id", workspaceId).or(NOT_FREELANCER)
      .or(`status.in.(active,on_notice),date_of_exit.gte.${nextDay(today, -EXIT_WINDOW_DAYS)}`),
    admin.from("hr_leave_balances").select("*").eq("workspace_id", workspaceId).in("leave_type_id", use.map((t) => t.id)).gte("year", year - 1).lte("year", year),
    admin.from("hr_leave_payouts").select("employee_id, leave_type_id, year").eq("workspace_id", workspaceId),
  ]);
  const paid = new Set((done ?? []).map(keyOf));
  const out: Due[] = [];
  for (const b of rows ?? []) {
    const e = (emps ?? []).find((x) => x.id === b.employee_id), t = use.find((x) => x.id === b.leave_type_id);
    if (!e || !t || paid.has(keyOf(b as Due))) continue;
    const exit = e.date_of_exit as string | null;
    const leaving = !!exit && leaveYear(t.accrual_type, exit, rules) === b.year;
    if (!leaving && b.year >= leaveYear(t.accrual_type, today, rules)) continue;
    // 2026 leftovers were carried into 2027 as in Keka (decided 28 Dec 2026), so they aren't paid out too.
    if (!leaving && b.year < FIRST_YEAR_END_PAYOUT) continue;
    // What carries over into the new year is not paid out as well.
    const left = round2(leftAtYearEnd(b, t.accrual_type, leaveStart(t, e), rules, leaving ? exit : null)) - (leaving ? 0 : Number(t.carry_forward_limit ?? 0));
    if (left <= 0) continue;
    const profile = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles) as { full_name: string } | null;
    out.push({
      employee_id: e.id, leave_type_id: t.id, year: b.year, name: profile?.full_name ?? e.full_name ?? e.employee_code, leave: t.name,
      why: leaving ? "leaving" : "year_end", exit: leaving ? exit : null, days: left, amount: Math.round(left * dayRate(e.salary_basic ? Number(e.salary_basic) : Number(e.salary_ctc ?? 0) * pay.basic_percent / 100) * 100) / 100,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const round2 = (v: number) => Math.round(v * 100) / 100;

const refuse = (ctx: AuthContext | null) =>
  ctx ? NextResponse.json({ error: "Forbidden" }, { status: 403 }) : NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET(request:NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return refuse(ctx);
  const admin = adminClient();
  const employee=request.nextUrl.searchParams.get("employee_id");
  let query=admin.from("hr_leave_payouts").select("id, employee_id, payroll_run_id, year, days, amount, status, note, created_at, hr_leave_types(name), hr_employees(employee_code, full_name, profiles(full_name))")
    .eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }).limit(200);
  if(employee) query=query.eq("employee_id",employee);
  const [list, { data: payouts,error }] = await Promise.all([due(admin, ctx.workspaceId),query]);
  if(error) return NextResponse.json({error:error.message},{status:400});
  return NextResponse.json({ due: employee ? list.filter(item=>item.employee_id===employee) : list, payouts: payouts ?? [] });
}

/**
 * POST { items: [{ employee_id, leave_type_id, year }], action?, note?, amount? }
 *  - action "salary" (default): adds them to the next salary
 *  - action "paid_outside": already paid outside the app (nothing goes in the salary)
 *  - action "skip": not paid, with a reason
 * Days and amounts are worked out here; "amount" changes one person's amount (with a note).
 */
export async function POST(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return refuse(ctx);
  const admin = adminClient();
  const body = await request.json().catch(() => ({}));
  const asked = new Set<string>((Array.isArray(body.items) ? body.items : []).map(keyOf));
  const items = (await due(admin, ctx.workspaceId)).filter((d) => asked.has(keyOf(d)));
  if (!items.length) return NextResponse.json({ error: "Nothing to pay out" }, { status: 400 });
  const action = ["salary", "paid_outside", "skip"].includes(body.action) ? body.action as string : "salary";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (action === "skip" && !note) return NextResponse.json({ error: "Write why it isn't paid" }, { status: 400 });
  const custom = body.amount === undefined || body.amount === null || body.amount === "" ? null : Number(body.amount);
  if (custom !== null) {
    if (items.length !== 1 || !Number.isFinite(custom) || custom < 0 || custom > 1e7) return NextResponse.json({ error: "Check the amount" }, { status: 400 });
    if (!note) return NextResponse.json({ error: "Write why the amount is different" }, { status: 400 });
  }
  const status = action === "salary" ? "pending" : action === "paid_outside" ? "paid_outside" : "skipped";
  for (const d of items) {
    const { error } = await admin.from("hr_leave_payouts").insert({
      workspace_id: ctx.workspaceId, employee_id: d.employee_id, leave_type_id: d.leave_type_id, year: d.year, days: d.days,
      amount: custom !== null ? Math.round(custom * 100) / 100 : d.amount, status, note: note || null, created_by: ctx.userId,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await admin.from("hr_leave_balances").update({ paid_out_days: d.days, updated_at: new Date().toISOString() })
      .eq("employee_id", d.employee_id).eq("leave_type_id", d.leave_type_id).eq("year", d.year);
  }
  await writeAuditLog(admin, ctx.workspaceId, {
    entity_type: "leave_payout", action: "created", performed_by: ctx.userId,
    description: `Unused leave of ${items.length} ${items.length === 1 ? "person" : "people"} ${action === "salary" ? "added to the next salary" : action === "paid_outside" ? "marked as already paid" : "marked as not paid"}`,
  });
  return NextResponse.json({ ok: true, count: items.length });
}

/** DELETE ?id=: takes back a payout that isn't in a payroll yet, or undoes "already paid" / "not paid". */
export async function DELETE(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return refuse(ctx);
  const admin = adminClient();
  const { data: p } = await admin.from("hr_leave_payouts").delete()
    .eq("id", request.nextUrl.searchParams.get("id") ?? "").eq("workspace_id", ctx.workspaceId).in("status", ["pending", "paid_outside", "skipped"]).is("payroll_run_id",null).select("*").maybeSingle();
  if (!p) return NextResponse.json({ error: "This payout was already paid or removed" }, { status: 404 });
  await admin.from("hr_leave_balances").update({ paid_out_days: 0, updated_at: new Date().toISOString() })
    .eq("employee_id", p.employee_id).eq("leave_type_id", p.leave_type_id).eq("year", p.year);
  return NextResponse.json({ ok: true });
}
