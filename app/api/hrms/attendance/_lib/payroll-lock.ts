import type { SupabaseClient } from "@supabase/supabase-js";

export async function payrollLock(db: SupabaseClient, ws: string, employee: unknown, from: unknown, to = from) {
  const { error } = await db.rpc("hr_check_payroll_impact", {
    ws,
    eid: employee,
    first_day: from,
    last_day: to,
    ack: null,
  });
  if (!error) return null;
  const locked = error.message.startsWith("Review approved payroll:");
  return Response.json(
    {
      error: locked
        ? "Approved payroll covers these dates. Changes are blocked. Contact payroll to review any adjustment."
        : "Unable to verify payroll dates. No change made.",
    },
    { status: locked ? 409 : 503 },
  );
}

// Batch imports must respect individual slip dates, including employees excluded from a run.
export async function approvedDates(db: SupabaseClient, ws: string, from: string, to: string) {
  const periods = new Map<string, { start: string; end: string }[]>();
  const { data: runs, error } = await db
    .from("hr_payroll_runs")
    .select("id,period_from,period_to")
    .eq("workspace_id", ws)
    .eq("status", "approved")
    .order("id")
    .limit(1000);
  if (error || !runs || runs.length === 1000) throw new Error("Unable to verify approved payroll cycles");
  for (let i = 0; i < runs.length; i += 80) {
    const batch = runs.slice(i, i + 80);
    const byId = new Map(batch.map((r) => [r.id, r]));
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await db
        .from("hr_payslips")
        .select("id,employee_id,payroll_run_id,period_from,period_to")
        .eq("workspace_id", ws)
        .in(
          "payroll_run_id",
          batch.map((r) => r.id),
        )
        .or("period_from.is.null,period_from.lte." + to)
        .or("period_to.is.null,period_to.gte." + from)
        .order("id")
        .range(offset, offset + 499);
      if (error || !data) throw new Error("Unable to verify approved payslips");
      for (const row of data) {
        const run = byId.get(row.payroll_run_id);
        const start = row.period_from ?? run?.period_from,
          end = row.period_to ?? run?.period_to;
        if (!start || !end) throw new Error("Approved payroll dates missing");
        if (start > to || end < from) continue;
        const list = periods.get(row.employee_id) ?? [];
        list.push({ start, end });
        periods.set(row.employee_id, list);
      }
      if (data.length < 500) break;
    }
  }
  const all = [...periods.values()].flat();
  // A calendar change can affect anyone in the workspace, including former employees.
  return (id: string | null, date: string, last = date) =>
    (id === null ? all : periods.get(id))?.some((p) => p.start <= last && p.end >= date) ?? false;
}

export async function calendarLock(db: SupabaseClient, workspace: string, date: string) {
  const locked = await approvedDates(db, workspace, date, date);
  return locked(null, date)
    ? Response.json(
        { error: "This holiday falls in an approved payroll period. Review any adjustment with payroll." },
        { status: 409 },
      )
    : null;
}
