import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, writeAuditLog } from "../../../attendance/_lib/helpers";

/**
 * A person's HR documents (PAN, Aadhaar, certificates...).
 * HR and the CEO see and manage everyone's; staff see and upload their own.
 * Files go straight from the browser to storage with a one-time upload link, so large files work.
 */
const BUCKET = "hr-documents";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, "_").slice(-120) || "file";

async function access(id: string) {
  const ctx = await getAuthContext();
  if (!ctx) return { error: fail("Unauthorized", 401) } as const;
  const hr = isHR(ctx.role);
  if (!hr && ctx.employeeId !== id) return { error: fail("Forbidden", 403) } as const;
  const db = adminClient();
  const { data: emp } = await db.from("hr_employees").select("id").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!emp) return { error: fail("Employee not found", 404) } as const;
  return { ctx, hr, db } as const;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await access(id);
  if ("error" in a) return a.error;
  const { data, error } = await a.db.from("hr_employee_documents")
    .select("id, document_type, document_name, file_path, file_size, created_at, uploaded_by")
    .eq("workspace_id", a.ctx.workspaceId).eq("employee_id", id).order("created_at", { ascending: false });
  if (error) return fail(error.message, 500);
  const docs = (data ?? []).map(({ uploaded_by, ...d }) => ({ ...d, mine: uploaded_by === a.ctx.userId }));
  return NextResponse.json({ documents: docs, canDeleteAll: a.hr }, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * POST { action: "start", file_name } -> a one-time upload link for a new file in this person's folder.
 * POST { action: "finish", path, document_type, document_name, file_size } -> saves it to their documents.
 * POST { action: "view", id } -> a short-lived link to open a file.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await access(id);
  if ("error" in a) return a.error;
  const body = await req.json().catch(() => ({}));
  const folder = `${a.ctx.workspaceId}/${id}/`;

  if (body.action === "start") {
    const path = `${folder}${Date.now()}-${safeName(String(body.file_name ?? "file"))}`;
    const { data, error } = await a.db.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return fail(error?.message ?? "Could not start the upload", 500);
    return NextResponse.json({ path: data.path, token: data.token });
  }

  if (body.action === "finish") {
    const path = String(body.path ?? "");
    if (!path.startsWith(folder)) return fail("Upload this person's file again");
    const type = String(body.document_type ?? "").trim().slice(0, 80) || "Other";
    const name = String(body.document_name ?? "").trim().slice(0, 160) || path.split("/").pop()!;
    // The file must really be in storage before it is listed.
    const { data: found } = await a.db.storage.from(BUCKET).list(folder, { search: path.slice(folder.length) });
    if (!found?.some((f) => folder + f.name === path)) return fail("The file did not finish uploading. Try again.");
    const { data, error } = await a.db.from("hr_employee_documents").insert({
      workspace_id: a.ctx.workspaceId, employee_id: id, document_type: type, document_name: name,
      file_path: path, file_size: Number(body.file_size) || null, uploaded_by: a.ctx.userId,
    }).select("id").single();
    if (error) return fail(error.message, 500);
    await writeAuditLog(a.db, a.ctx.workspaceId, {
      entity_type: "employee", entity_id: id, action: "document_uploaded", description: `${type}: ${name}`, performed_by: a.ctx.userId,
    }).catch(() => {});
    return NextResponse.json({ ok: true, id: data.id });
  }

  if (body.action === "view") {
    const { data: doc } = await a.db.from("hr_employee_documents").select("file_path")
      .eq("workspace_id", a.ctx.workspaceId).eq("employee_id", id).eq("id", String(body.id ?? "")).maybeSingle();
    if (!doc) return fail("Document not found", 404);
    const { data, error } = await a.db.storage.from(BUCKET).createSignedUrl(doc.file_path, 120);
    if (error || !data) return fail("Could not open the file", 500);
    return NextResponse.json({ url: data.signedUrl });
  }

  return fail("Unknown action");
}

/** DELETE ?doc= : HR any document; staff only files they uploaded themselves. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await access(id);
  if ("error" in a) return a.error;
  const docId = req.nextUrl.searchParams.get("doc") ?? "";
  const { data: doc } = await a.db.from("hr_employee_documents").select("id, file_path, uploaded_by, document_type, document_name")
    .eq("workspace_id", a.ctx.workspaceId).eq("employee_id", id).eq("id", docId).maybeSingle();
  if (!doc) return fail("Document not found", 404);
  if (!a.hr && doc.uploaded_by !== a.ctx.userId) return fail("Only HR can remove this document", 403);
  const { error } = await a.db.from("hr_employee_documents").delete().eq("id", doc.id);
  if (error) return fail(error.message, 500);
  await a.db.storage.from(BUCKET).remove([doc.file_path]).catch(() => {});
  await writeAuditLog(a.db, a.ctx.workspaceId, {
    entity_type: "employee", entity_id: id, action: "document_deleted", description: `${doc.document_type}: ${doc.document_name}`, performed_by: a.ctx.userId,
  }).catch(() => {});
  return NextResponse.json({ ok: true });
}
