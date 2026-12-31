import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, writeAuditLog } from "../../../attendance/_lib/helpers";

/** Education and work history on a profile. HR and the CEO manage everyone's; staff manage their own. */
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const TABLE = { education: "hr_employee_education", work: "hr_employee_work_history" } as const;
type Kind = keyof typeof TABLE;
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const year = (v: unknown) => { const n = Number(v); return v === "" || v == null ? null : Number.isInteger(n) && n >= 1950 && n <= 2100 ? n : NaN; };
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : v ? "bad" : null);

async function access(id: string) {
  const ctx = await getAuthContext();
  if (!ctx) return { error: fail("Unauthorized", 401) } as const;
  if (!isHR(ctx.role) && ctx.employeeId !== id) return { error: fail("Forbidden", 403) } as const;
  const db = adminClient();
  const { data: emp } = await db.from("hr_employees").select("id").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!emp) return { error: fail("Employee not found", 404) } as const;
  return { ctx, db } as const;
}

function clean(kind: Kind, b: Record<string, unknown>): Record<string, unknown> | string {
  if (kind === "education") {
    const row = {
      qualification: text(b.qualification, 120), institution: text(b.institution, 160), field_of_study: text(b.field_of_study, 120),
      start_year: year(b.start_year), end_year: year(b.end_year), grade: text(b.grade, 40),
    };
    if (!row.qualification) return "Enter the qualification";
    if (!row.institution) return "Enter the school or college";
    if (Number.isNaN(row.start_year) || Number.isNaN(row.end_year)) return "Years look like 2020";
    if (row.start_year && row.end_year && row.end_year < row.start_year) return "The end year is before the start year";
    return row;
  }
  const current = b.is_current === true;
  const row = {
    company_name: text(b.company_name, 160), designation: text(b.designation, 120),
    start_date: date(b.start_date), end_date: current ? null : date(b.end_date), is_current: current, responsibilities: text(b.responsibilities, 2000),
  };
  if (!row.company_name) return "Enter the company";
  if (!row.designation) return "Enter the designation";
  if (row.start_date === "bad" || row.end_date === "bad") return "Check the dates";
  if (row.start_date && row.end_date && row.end_date < row.start_date) return "The end date is before the start date";
  return row;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await access(id);
  if ("error" in a) return a.error;
  const [edu, work] = await Promise.all([
    a.db.from(TABLE.education).select("id, qualification, institution, field_of_study, start_year, end_year, grade")
      .eq("workspace_id", a.ctx.workspaceId).eq("employee_id", id).order("end_year", { ascending: false, nullsFirst: false }),
    a.db.from(TABLE.work).select("id, company_name, designation, start_date, end_date, is_current, responsibilities")
      .eq("workspace_id", a.ctx.workspaceId).eq("employee_id", id).order("start_date", { ascending: false, nullsFirst: false }),
  ]);
  if (edu.error || work.error) return fail((edu.error ?? work.error)!.message, 500);
  return NextResponse.json({ education: edu.data ?? [], work: work.data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

/** POST { kind, entry_id?, ...fields }: add, or change an entry when entry_id is given. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await access(id);
  if ("error" in a) return a.error;
  const body = await req.json().catch(() => ({}));
  const kind = body.kind as Kind;
  if (!TABLE[kind]) return fail("Choose education or work");
  const row = clean(kind, body);
  if (typeof row === "string") return fail(row);
  const q = body.entry_id
    ? a.db.from(TABLE[kind]).update(row).eq("id", String(body.entry_id)).eq("employee_id", id).eq("workspace_id", a.ctx.workspaceId).select("id").maybeSingle()
    : a.db.from(TABLE[kind]).insert({ ...row, workspace_id: a.ctx.workspaceId, employee_id: id }).select("id").single();
  const { data, error } = await q;
  if (error) return fail(error.message, 500);
  if (!data) return fail("Entry not found", 404);
  await writeAuditLog(a.db, a.ctx.workspaceId, {
    entity_type: "employee", entity_id: id, action: "update",
    description: `${body.entry_id ? "Changed" : "Added"} ${kind === "education" ? "education" : "work experience"}`, performed_by: a.ctx.userId,
  }).catch(() => {});
  return NextResponse.json({ ok: true, id: data.id });
}

/** DELETE ?kind=&entry= */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await access(id);
  if ("error" in a) return a.error;
  const kind = req.nextUrl.searchParams.get("kind") as Kind;
  if (!TABLE[kind]) return fail("Choose education or work");
  const { data, error } = await a.db.from(TABLE[kind]).delete().eq("id", req.nextUrl.searchParams.get("entry") ?? "")
    .eq("employee_id", id).eq("workspace_id", a.ctx.workspaceId).select("id").maybeSingle();
  if (error) return fail(error.message, 500);
  if (!data) return fail("Entry not found", 404);
  await writeAuditLog(a.db, a.ctx.workspaceId, {
    entity_type: "employee", entity_id: id, action: "update",
    description: `Removed ${kind === "education" ? "education" : "work experience"}`, performed_by: a.ctx.userId,
  }).catch(() => {});
  return NextResponse.json({ ok: true });
}
