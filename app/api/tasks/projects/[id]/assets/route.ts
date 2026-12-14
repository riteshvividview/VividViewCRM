import { NextResponse, type NextRequest } from "next/server";
import { loadProject } from "../../_lib";
import { readOnlyResponse } from "../../../_lib/helpers";
import { R2_MAX_BYTES, clean, deleteR2, downloadUrls, presignPut, r2Enabled, r2ObjectSize, signedUrls } from "../../../_lib/files";
import { NOT_READY, assetFolder, syncAssets, tableMissing } from "../../../_lib/brand-assets";

type Params = { params: Promise<{ id: string }> };
const ASSET = "id, kind, file_path, file_name, size_bytes, mime_type, uploaded_by, created_at";
const LOGO_MAX = 10 * 1024 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/gif"];
const err = (error: string, status = 400) => NextResponse.json({ error }, { status });
const dbErr = (e: { code?: string; message: string }) => (tableMissing(e) ? err(NOT_READY, 503) : err(e.message));

/** The brand's files, logo and colours. Everyone in the workspace can see and download them. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  const [assets, colors] = await Promise.all([
    r.admin.from("brand_assets").select(ASSET).eq("project_id", id).order("created_at", { ascending: false }),
    r.admin.from("brand_colors").select("id, hex, name").eq("project_id", id).order("created_at"),
  ]);
  const bad = assets.error ?? colors.error;
  if (bad) return dbErr(bad);
  const rows = assets.data ?? [];
  const stored = rows.map((a) => ({ file_path: a.file_path as string, storage: "r2" as const, file_name: a.file_name as string }));
  const people = [...new Set(rows.map((a) => a.uploaded_by).filter(Boolean))] as string[];
  const [urls, downloads, names] = await Promise.all([
    signedUrls(r.admin, stored), downloadUrls(r.admin, stored),
    people.length ? r.admin.from("profiles").select("user_id, full_name").in("user_id", people) : { data: [] },
  ]);
  const nameOf = new Map((names.data ?? []).map((p) => [p.user_id, p.full_name]));
  const list = rows.map(({ file_path, uploaded_by, ...a }) => ({
    ...a, url: urls.get(file_path) ?? null, download_url: downloads.get(file_path) ?? null,
    by: uploaded_by ? nameOf.get(uploaded_by) ?? null : null,
    can_delete: !r.ctx.readOnly && (r.canManage || uploaded_by === r.ctx.userId),
  }));
  return NextResponse.json({
    logo: list.find((a) => a.kind === "logo") ?? null,
    files: list.filter((a) => a.kind === "file"),
    colors: colors.data ?? [],
    can_add: !r.ctx.readOnly, can_manage: r.canManage && !r.ctx.readOnly,
  });
}

/**
 * POST { action: "presign", kind, file_name, size, mime } → address the browser sends the file to.
 * POST { action: "confirm", kind, path, file_name, mime } → records the finished upload (a new logo replaces the old one).
 * POST { action: "color", hex, name } → adds a colour.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  const b = await request.json().catch(() => ({}));

  if (b.action === "color") {
    const hex = typeof b.hex === "string" ? b.hex.trim().toUpperCase() : "";
    if (!/^#[0-9A-F]{6}$/.test(hex)) return err("Enter a colour code like #1A2B3C");
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 40) || null : null;
    const { error } = await r.admin.from("brand_colors").insert({ workspace_id: r.ctx.workspaceId, project_id: id, hex, name, created_by: r.ctx.userId });
    if (error) return error.code === "23505" ? err("This colour is already in the palette", 409) : dbErr(error);
    syncAssets(r.ctx.workspaceId, id);
    return NextResponse.json({ ok: true });
  }

  const kind = b.kind === "logo" ? "logo" : "file";
  const fileName = typeof b.file_name === "string" ? b.file_name.trim().slice(0, 255) : "";
  const mime = typeof b.mime === "string" && b.mime ? b.mime.slice(0, 150) : "application/octet-stream";
  if (!r2Enabled()) return err("File storage is not connected", 503);

  const { data: oldLogo, error: logoErr } = await r.admin.from("brand_assets").select("id, file_path").eq("project_id", id).eq("kind", "logo").maybeSingle();
  if (logoErr) return dbErr(logoErr);
  if (kind === "logo") {
    if (oldLogo && !r.canManage) return err("Only team leads and the CEO can replace the logo", 403);
    if (!LOGO_TYPES.includes(mime)) return err("The logo must be a PNG, JPG, WEBP, GIF or SVG image");
  }
  const folder = assetFolder(r.ctx.workspaceId, r.project.name);

  if (b.action === "presign") {
    if (!fileName) return err("File name is required");
    const size = Number(b.size) || 0;
    if (size > R2_MAX_BYTES) return err(`${fileName} is larger than 5 GB`);
    if (kind === "logo" && size > LOGO_MAX) return err("The logo can be up to 10 MB");
    const path = `${folder}${crypto.randomUUID().slice(0, 8)}-${clean(fileName, 120)}`;
    return NextResponse.json({ path, upload_url: await presignPut(path, mime) });
  }

  if (b.action === "confirm") {
    const path = typeof b.path === "string" ? b.path : "";
    // Only a fresh upload into this brand's own assets folder.
    if (!path.startsWith(folder) || path.slice(folder.length).includes("/")) return err("The brand was renamed during the upload, please try again");
    const { data: saved } = await r.admin.from("brand_assets").select("id").eq("file_path", path).maybeSingle();
    if (saved) return NextResponse.json({ ok: true }); // the same upload confirmed twice
    const size = await r2ObjectSize(path);
    if (size === null) return err("Upload did not finish, please try again");
    if (kind === "logo" && size > LOGO_MAX) { await deleteR2([path]); return err("The logo can be up to 10 MB"); }
    const row = { workspace_id: r.ctx.workspaceId, project_id: id, kind, file_path: path, file_name: fileName || "file", size_bytes: size, mime_type: mime, uploaded_by: r.ctx.userId };
    // The logo row gets a new id, so browsers never show the old picture.
    if (kind === "logo" && oldLogo) await r.admin.from("brand_assets").delete().eq("id", oldLogo.id);
    const { error } = await r.admin.from("brand_assets").insert(row);
    if (error) {
      await deleteR2([path]).catch(() => {});
      return error.code === "23505" ? err("Someone else just added a logo", 409) : dbErr(error);
    }
    if (kind === "logo" && oldLogo) await deleteR2([oldLogo.file_path]).catch(() => {});
    syncAssets(r.ctx.workspaceId, id, kind === "logo");
    return NextResponse.json({ ok: true });
  }
  return err("Unknown action");
}

/** DELETE ?asset= (uploader, team leads, CEO) or ?color= (team leads, CEO). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  if (r.ctx.readOnly) return readOnlyResponse();
  const color = request.nextUrl.searchParams.get("color");
  if (color) {
    if (!r.canManage) return err("Only team leads and the CEO can remove colours", 403);
    const { error } = await r.admin.from("brand_colors").delete().eq("id", color).eq("project_id", id);
    if (error) return dbErr(error);
    syncAssets(r.ctx.workspaceId, id);
    return NextResponse.json({ ok: true });
  }
  const { data: a, error } = await r.admin.from("brand_assets").select("id, kind, file_path, uploaded_by")
    .eq("id", request.nextUrl.searchParams.get("asset") ?? "").eq("project_id", id).maybeSingle();
  if (error) return dbErr(error);
  if (!a) return err("This file was already removed", 404);
  if (!r.canManage && a.uploaded_by !== r.ctx.userId) return err("Only the person who added it, team leads and the CEO can delete this", 403);
  const { error: delErr } = await r.admin.from("brand_assets").delete().eq("id", a.id);
  if (delErr) return dbErr(delErr);
  await deleteR2([a.file_path]).catch(() => {});
  syncAssets(r.ctx.workspaceId, id, a.kind === "logo");
  return NextResponse.json({ ok: true });
}
