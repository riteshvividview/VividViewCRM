import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../../attendance/_lib/helpers";

/**
 * DELETE: removes a leave type that nobody has used. Once it has requests or used days it
 * stays (old leave and payslips point to it); switch it off instead.
 */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const admin = adminClient();
  const { data: type } = await admin.from("hr_leave_types").select("id, name").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!type) return NextResponse.json({ error: "Leave type not found" }, { status: 404 });

  const [{ count: requests }, { data: balances }] = await Promise.all([
    admin.from("hr_leave_applications").select("id", { count: "exact", head: true }).eq("leave_type_id", id),
    admin.from("hr_leave_balances").select("id, used_days, pending_days, paid_out_days").eq("leave_type_id", id),
  ]);
  const usedRows = (balances ?? []).filter((b) => Number(b.used_days ?? 0) || Number(b.pending_days ?? 0) || Number(b.paid_out_days ?? 0)).length;
  if ((requests ?? 0) > 0 || usedRows > 0) {
    const what = (requests ?? 0) > 0 ? `${requests} leave request${requests === 1 ? "" : "s"}` : "used days";
    return NextResponse.json({ error: `${type.name} has ${what}, so it can't be deleted. Switch off "In use" to hide it; old leave is kept.` }, { status: 409 });
  }

  // Unused quotas and policy lines go with it.
  await admin.from("hr_leave_balances").delete().eq("leave_type_id", id).eq("workspace_id", ctx.workspaceId);
  await admin.from("hr_leave_policy_rules").delete().eq("leave_type_id", id);
  const { error } = await admin.from("hr_leave_types").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
  if (error) return NextResponse.json({ error: `${type.name} is still linked to other records, so it can't be deleted. Switch off "In use" instead.` }, { status: 409 });
  return NextResponse.json({ ok: true });
}
