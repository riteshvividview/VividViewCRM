import { NextResponse } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../../attendance/_lib/helpers";

const STORED = "hr-documents:";

/** The receipt files of one claim, as links that work for five minutes. Only its owner, HR and the CEO. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const admin = adminClient();
  const { data: claim } = await admin.from("hr_expense_claims").select("employee_id, receipt_url").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!claim || (!isHR(ctx.role) && claim.employee_id !== ctx.employeeId)) return NextResponse.json({ error: "Claim not found" }, { status: 404 });
  // Only ever the claim's own folder, whatever was typed in the link field.
  const folder = `${ctx.workspaceId}/${claim.employee_id}/receipts/${id}`;
  if (claim.receipt_url !== STORED + folder) return NextResponse.json({ files: [] });
  const { data: list, error } = await admin.storage.from("hr-documents").list(folder, { limit: 100, sortBy: { column: "name", order: "asc" } });
  if (error) return NextResponse.json({ error: "The receipts could not be read" }, { status: 502 });
  if (!list?.length) return NextResponse.json({ files: [] });
  const { data: urls } = await admin.storage.from("hr-documents").createSignedUrls(list.map((f) => `${folder}/${f.name}`), 300);
  return NextResponse.json({ files: (urls ?? []).flatMap((u, i) => (u.signedUrl ? [{ name: list[i].name.replace(/^\d+-/, ""), url: u.signedUrl }] : [])) });
}
