import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient, getAuthContext, syncWorkspace, type AuthContext } from "../_lib/helpers";
import { clean, deleteR2, keepReady, listR2, moveR2, presignPut, presignR2, putFolderMarker, r2Enabled, r2Exists, type R2Object } from "../_lib/files";
import { UNATTACHED_GRACE_MS, cleanupPlan, storageSummary } from "../_lib/storage-stats";
import { assetChecker, assetsMoved } from "../_lib/brand-assets";

/**
 * Cloudflare R2 browser for the CEO. Paths in and out are relative to the
 * workspace folder ("Brand/Team/2026-11/…"); the workspace id is never exposed
 * and nothing outside it can be reached.
 *
 * Every change keeps the task records in step: moved or renamed files keep
 * opening from their tasks, deleted ones stay listed on the task as removed.
 */

const MAX_LISTED = 20000;    // objects read per request
const MAX_RETURNED = 500;    // files sent back in one response
const MAX_CHANGED = 5000;    // objects one rename / move / delete may touch
const CONCURRENCY = 8;

const SECTION_OF: Record<string, string> = { brief: "brief", refs: "reference", "main-files": "main", chat: "chat" };

type FileType = "image" | "video" | "audio" | "pdf" | "document" | "design" | "archive" | "other";
const TYPE_EXT: Record<Exclude<FileType, "other">, string[]> = {
  image: ["jpg", "jpeg", "png", "gif", "webp", "svg", "heic", "heif", "bmp", "tif", "tiff", "avif"],
  video: ["mp4", "mov", "m4v", "webm", "avi", "mkv", "wmv"],
  audio: ["mp3", "wav", "m4a", "aac", "ogg", "flac"],
  pdf: ["pdf"],
  document: ["doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "txt", "rtf", "odt", "ods", "odp", "md", "pages", "numbers", "key"],
  design: ["psd", "ai", "eps", "indd", "fig", "sketch", "xd", "aep", "prproj", "cdr", "afdesign", "afphoto"],
  archive: ["zip", "rar", "7z", "tar", "gz"],
};
const typeOf = (name: string): FileType => {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  for (const [t, list] of Object.entries(TYPE_EXT)) if (list.includes(ext)) return t as FileType;
  return "other";
};
/** Stored names start with 8 random characters so two uploads never clash; people never see them. */
const displayName = (fileName: string) => fileName.replace(/^[0-9a-f]{8}-/i, "");

const err = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function ceo(): Promise<{ ctx: AuthContext; admin: SupabaseClient } | NextResponse> {
  const ctx = await getAuthContext();
  if (!ctx) return err("Unauthorized", 401);
  if (ctx.role !== "super_admin") return err("Only the CEO can open storage", 403);
  if (!r2Enabled()) return err("Cloudflare R2 is not connected", 503);
  return { ctx, admin: adminClient() };
}

/** "a/b/" style folder path, validated. Empty string is the top. */
function folderPath(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") return null;
  const parts = raw.split("/").filter(Boolean);
  if (parts.some((p) => p === "." || p === ".." || p.includes("\\"))) return null;
  return parts.length ? `${parts.join("/")}/` : "";
}
/** "a/b/file.ext", validated. */
function filePath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.endsWith("/")) return null;
  const parts = raw.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p.includes("\\"))) return null;
  return parts.join("/");
}

async function inPool<T>(items: T[], fn: (item: T) => Promise<void>): Promise<number> {
  let failed = 0, i = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try { await fn(item); } catch { failed++; }
    }
  }));
  return failed;
}

interface Linked { id: string; task_id: string; kind: string; file_name: string | null; mime_type: string | null; uploaded_by: string | null; created_at: string }

/** Task records for the given full keys. */
async function attachmentsFor(admin: SupabaseClient, ws: string, keys: string[]) {
  const map = new Map<string, Linked>();
  for (let i = 0; i < keys.length; i += 150) {
    const { data } = await admin.from("task_attachments")
      .select("id, task_id, kind, file_name, mime_type, uploaded_by, created_at, file_path")
      .eq("workspace_id", ws).eq("storage", "r2").in("file_path", keys.slice(i, i + 150));
    for (const a of data ?? []) map.set(a.file_path as string, a as Linked);
  }
  return map;
}

// ── GET: one folder, or a search through a folder and everything below it ──
export async function GET(request: NextRequest) {
  const r = await ceo();
  if (r instanceof NextResponse) return r;
  const { ctx, admin } = r;
  const sp = request.nextUrl.searchParams;
  const prefix = folderPath(sp.get("prefix"));
  if (prefix === null) return err("Invalid folder");
  const root = `${ctx.workspaceId}/`;

  // Usage, breakdown and clean-up schedule (shared with Task settings).
  if (sp.get("summary") === "1") {
    try { return NextResponse.json(await storageSummary(admin, ctx.workspaceId)); }
    catch (e) { return err(`Could not read Cloudflare: ${e instanceof Error ? e.message : "unknown error"}`, 502); }
  }

  let listing: { objects: R2Object[]; truncated: boolean };
  let markers: R2Object[] = [];
  try {
    const all = await listR2(root + prefix, MAX_LISTED, { markers: true });
    markers = all.objects.filter((o) => o.key.endsWith("/"));
    listing = { objects: all.objects.filter((o) => !o.key.endsWith("/")), truncated: all.truncated };
  } catch (e) {
    return err(`Could not read Cloudflare: ${e instanceof Error ? e.message : "unknown error"}`, 502);
  }

  // Every file below a folder, for "Download as zip" (paths and sizes only).
  if (sp.get("flat") === "1") {
    const files = listing.objects.slice(0, 2000).map((o) => ({ path: o.key.slice(root.length), size: o.size }));
    return NextResponse.json({ files, truncated: listing.objects.length > 2000 || listing.truncated });
  }

  // Every folder path below the workspace (for "Move to"), only when asked.
  if (sp.get("folders") === "1") {
    const all = await listR2(root, MAX_LISTED, { markers: true }).catch(() => ({ objects: [] as R2Object[], truncated: false }));
    const set = new Set<string>();
    for (const o of all.objects) {
      const parts = o.key.slice(root.length).split("/").slice(0, -1);
      for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join("/") + "/");
    }
    return NextResponse.json({ folders: [...set].sort((a, b) => a.localeCompare(b)) });
  }

  const q = (sp.get("q") ?? "").trim().toLowerCase();
  const type = sp.get("type") ?? "";
  const section = sp.get("section") ?? "";
  const linkedFilter = sp.get("linked") ?? "";
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  const minSize = Number(sp.get("min_size") ?? 0) || 0;
  const month = /^\d{4}-\d{2}$/.test(sp.get("month") ?? "") ? sp.get("month")! : "";
  const sort = sp.get("sort") ?? "name";
  const cleanupFilter = sp.get("cleanup") ?? "";
  const searching = !!(q || type || section || linkedFilter || from || to || minSize || month || cleanupFilter);

  const rel = (key: string) => key.slice(root.length);
  const totalBytes = listing.objects.reduce((s, o) => s + o.size, 0);

  // Immediate subfolders with what they hold.
  const folders = new Map<string, { name: string; path: string; files: number; bytes: number; modified: string }>();
  const here: R2Object[] = [];
  for (const o of listing.objects) {
    const rest = rel(o.key).slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1) { here.push(o); continue; }
    const name = rest.slice(0, slash);
    const f = folders.get(name) ?? { name, path: `${prefix}${name}/`, files: 0, bytes: 0, modified: o.modified };
    f.files++; f.bytes += o.size; if (o.modified > f.modified) f.modified = o.modified;
    folders.set(name, f);
  }
  // Empty folders (created here, nothing uploaded yet) still show.
  for (const m of markers) {
    const rest = rel(m.key).slice(prefix.length);
    const name = rest.split("/")[0];
    if (name && !folders.has(name)) folders.set(name, { name, path: `${prefix}${name}/`, files: 0, bytes: 0, modified: m.modified });
  }

  // Files to show: this folder's own, or everything below when searching/filtering.
  let candidates = searching ? listing.objects : here;
  candidates = candidates.filter((o) => {
    const path = rel(o.key);
    const name = displayName(path.split("/").pop() ?? "");
    if (q && !name.toLowerCase().includes(q) && !path.toLowerCase().includes(q)) return false;
    if (type && typeOf(name) !== type) return false;
    if (section && SECTION_OF[path.split("/").slice(-2, -1)[0] ?? ""] !== section) return false;
    if (from && o.modified < from) return false;
    if (to && o.modified > `${to}T23:59:59.999Z`) return false;
    if (minSize && o.size < minSize) return false;
    if (month && !path.split("/").includes(month)) return false;
    return true;
  });

  const isAsset = await assetChecker(admin, ctx.workspaceId);

  // When each reference / chat file will be cleaned up (and which are kept).
  const plan = await cleanupPlan(admin, ctx.workspaceId);
  const planByKey = new Map(plan.items.map((i) => [i.key, i]));
  if (cleanupFilter === "scheduled") candidates = candidates.filter((o) => !!planByKey.get(o.key)?.deletes_on);
  if (cleanupFilter === "kept") candidates = candidates.filter((o) => !!planByKey.get(o.key)?.keep);
  if (cleanupFilter === "unattached") {
    const known = await attachmentsFor(admin, ctx.workspaceId, candidates.map((o) => o.key));
    candidates = candidates.filter((o) => !known.has(o.key) && !isAsset(o.key));
  }

  // Linked / not linked needs the task records, so look them up for all candidates (in chunks).
  let links = new Map<string, Linked>();
  if (linkedFilter) {
    links = await attachmentsFor(admin, ctx.workspaceId, candidates.map((o) => o.key));
    candidates = candidates.filter((o) => (linkedFilter === "yes" ? links.has(o.key) : !links.has(o.key) && !isAsset(o.key)));
  }

  const sorters: Record<string, (a: R2Object, b: R2Object) => number> = {
    name: (a, b) => displayName(a.key.split("/").pop()!).localeCompare(displayName(b.key.split("/").pop()!)),
    newest: (a, b) => b.modified.localeCompare(a.modified),
    oldest: (a, b) => a.modified.localeCompare(b.modified),
    largest: (a, b) => b.size - a.size,
    smallest: (a, b) => a.size - b.size,
  };
  candidates.sort(sorters[sort] ?? sorters.name);
  const matched = { files: candidates.length, bytes: candidates.reduce((s, o) => s + o.size, 0) };
  const page = candidates.slice(0, MAX_RETURNED);

  if (!linkedFilter) links = await attachmentsFor(admin, ctx.workspaceId, page.map((o) => o.key));
  const taskIds = [...new Set([...links.values()].map((a) => a.task_id))];
  const people = [...new Set([...links.values()].map((a) => a.uploaded_by).filter(Boolean))] as string[];
  const [{ data: tasks }, { data: profiles }] = await Promise.all([
    taskIds.length ? admin.from("tasks").select("id, title, number, status, project:task_projects!project_id(key)").in("id", taskIds) : Promise.resolve({ data: [] }),
    people.length ? admin.from("profiles").select("user_id, full_name").in("user_id", people) : Promise.resolve({ data: [] }),
  ]);
  const taskById = new Map((tasks ?? []).map((t) => [t.id, t]));
  const nameById = new Map((profiles ?? []).map((p) => [p.user_id, p.full_name]));

  const files = page.map((o) => {
    const path = rel(o.key);
    const a = links.get(o.key);
    const t = a ? taskById.get(a.task_id) : undefined;
    const project = t ? (Array.isArray(t.project) ? t.project[0] : t.project) as { key?: string | null } | null : null;
    const name = a?.file_name || displayName(path.split("/").pop() ?? "");
    return {
      path, name, size: o.size, modified: o.modified, type: typeOf(name),
      folder: path.split("/").slice(0, -1).join("/"),
      section: SECTION_OF[path.split("/").slice(-2, -1)[0] ?? ""] ?? null,
      cleanup: planByKey.has(o.key) ? { deletes_on: planByKey.get(o.key)!.deletes_on, keep: planByKey.get(o.key)!.keep } : null,
      created_at: a?.created_at ?? null,
      brand_asset: isAsset(o.key),
      linked: a ? {
        attachment_id: a.id, kind: a.kind, mime_type: a.mime_type,
        uploaded_by: a.uploaded_by ? nameById.get(a.uploaded_by) ?? null : null,
        task: t ? { id: t.id, title: t.title, status: t.status, code: t.number ? `${project?.key ?? "TASK"}-${t.number}` : null } : null,
      } : null,
    };
  });

  const folderSort: Record<string, (a: { name: string; bytes: number; modified: string }, b: { name: string; bytes: number; modified: string }) => number> = {
    newest: (a, b) => b.modified.localeCompare(a.modified), oldest: (a, b) => a.modified.localeCompare(b.modified),
    largest: (a, b) => b.bytes - a.bytes, smallest: (a, b) => a.bytes - b.bytes,
  };
  const folderList = searching
    ? (q ? [...folders.values()].filter((f) => f.name.toLowerCase().includes(q)) : [])
    : [...folders.values()];
  folderList.sort(folderSort[sort] ?? ((a, b) => a.name.localeCompare(b.name)));

  // Top-level folders (brands) and months, for the filter menus.
  const brands = new Set<string>(), months = new Set<string>();
  for (const o of listing.objects) {
    const parts = rel(o.key).split("/");
    if (parts.length > 1) brands.add(parts[0]);
    const m = parts.find((p) => /^\d{4}-\d{2}$/.test(p));
    if (m) months.add(m);
  }

  return NextResponse.json({
    prefix, searching,
    folder: { files: listing.objects.length, bytes: totalBytes, truncated: listing.truncated },
    matched, shown: files.length, keep_available: plan.keep_available,
    folders: folderList, files,
    brands: prefix ? [] : [...brands].sort(), months: [...months].sort().reverse(),
  });
}

// ── POST: url / rename / move / delete ──────────────────────────────────────
export async function POST(request: NextRequest) {
  const r = await ceo();
  if (r instanceof NextResponse) return r;
  const { ctx, admin } = r;
  const root = `${ctx.workspaceId}/`;
  const body = await request.json().catch(() => ({}));

  if (body.action === "keep") {
    const path = filePath(body.path);
    if (!path) return err("Invalid file");
    if (!(await keepReady(admin))) return err("Run RUN-ME-50-storage-manager.sql in Supabase first to keep files from clean-up.", 503);
    const { data, error } = await admin.from("task_attachments").update({ keep: !!body.keep })
      .eq("workspace_id", ctx.workspaceId).eq("storage", "r2").eq("file_path", root + path).in("kind", ["reference", "chat"]).select("id");
    if (error) return err(error.message);
    if (!data?.length) return err("Only reference files and chat media are cleaned up, so only they can be kept", 400);
    return NextResponse.json({ ok: true, keep: !!body.keep });
  }

  if (body.action === "clean_unattached") {
    const [{ objects }, { data: known }, isAsset] = await Promise.all([
      listR2(root, 50000),
      admin.from("task_attachments").select("file_path").eq("workspace_id", ctx.workspaceId).eq("storage", "r2").not("file_path", "is", null).limit(50000),
      assetChecker(admin, ctx.workspaceId),
    ]);
    const set = new Set((known ?? []).map((k) => k.file_path as string));
    // Not right after upload: a task file may still be finishing.
    const cutoff = new Date(Date.now() - UNATTACHED_GRACE_MS).toISOString();
    const keys = objects.filter((o) => !set.has(o.key) && !isAsset(o.key) && o.modified < cutoff).map((o) => o.key);
    if (!keys.length) return NextResponse.json({ ok: true, deleted: 0, bytes: 0 });
    const failed = new Set(await deleteR2(keys));
    const bytes = objects.filter((o) => keys.includes(o.key) && !failed.has(o.key)).reduce((sum, o) => sum + o.size, 0);
    return NextResponse.json({ ok: true, deleted: keys.length - failed.size, failed: failed.size, bytes });
  }

  if (body.action === "upload_url") {
    const folder = folderPath(body.folder);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (folder === null) return err("Invalid folder");
    if (!name || /[/\\]/.test(name)) return err("Invalid file name");
    const size = Number(body.size) || 0;
    if (size > 5 * 1024 ** 3) return err("Files up to 5 GB can be uploaded here");
    const path = `${folder}${crypto.randomUUID().slice(0, 8)}-${clean(name, 120)}`;
    const type = typeof body.type === "string" && body.type ? body.type : "application/octet-stream";
    return NextResponse.json({ path, url: await presignPut(root + path, type), type });
  }

  if (body.action === "new_folder") {
    const parent = folderPath(body.parent);
    const raw = typeof body.name === "string" ? body.name.trim() : "";
    if (parent === null) return err("Invalid folder");
    if (!raw || /[/\\]/.test(raw)) return err("Enter a name without slashes");
    const target = `${parent}${clean(raw, 80)}/`;
    const { objects } = await listR2(root + target, 1, { markers: true });
    if (objects.length) return err("A folder with this name already exists here", 409);
    await putFolderMarker(root + target);
    return NextResponse.json({ ok: true, path: target });
  }

  if (body.action === "urls") {
    const paths = (Array.isArray(body.paths) ? body.paths : []).map(filePath).filter(Boolean).slice(0, 2000) as string[];
    if (!paths.length) return err("Nothing to download");
    const urls = await Promise.all(paths.map(async (path) => ({ path, url: await presignR2(root + path) })));
    return NextResponse.json({ urls });
  }

  if (body.action === "url") {
    const path = filePath(body.path);
    if (!path) return err("Invalid file");
    if (!(await r2Exists(root + path))) return err("This file no longer exists", 404);
    const name = typeof body.name === "string" && body.name ? body.name : displayName(path.split("/").pop()!);
    return NextResponse.json({ url: await presignR2(root + path, body.download ? name : undefined) });
  }

  if (body.action === "rename") {
    const path = filePath(body.path);
    const raw = typeof body.name === "string" ? body.name.trim() : "";
    if (!path) return err("Invalid file");
    if (!raw || /[/\\]/.test(raw)) return err("Enter a name without slashes");
    const old = path.split("/").pop()!;
    const ext = old.includes(".") ? old.slice(old.lastIndexOf(".")) : "";
    // Keep the extension when it was left out, so the file still opens.
    const wanted = raw.includes(".") || !ext ? raw : `${raw}${ext}`;
    const stamp = old.match(/^[0-9a-f]{8}-/i)?.[0] ?? "";
    const nextName = `${stamp}${clean(wanted, 120)}`;
    const target = [...path.split("/").slice(0, -1), nextName].join("/");
    if (target === path) return NextResponse.json({ ok: true, path });
    if (!(await r2Exists(root + path))) return err("This file no longer exists", 404);
    // Two files that look the same in one folder would be confusing, whatever their hidden prefix.
    const folder = path.split("/").slice(0, -1).join("/");
    const { objects: siblings } = await listR2(`${root}${folder ? folder + "/" : ""}`, MAX_LISTED);
    const taken = siblings.some((o) => o.key !== root + path && o.key.slice(root.length).split("/").slice(0, -1).join("/") === folder
      && displayName(o.key.split("/").pop()!).toLowerCase() === displayName(nextName).toLowerCase());
    if (taken || (await r2Exists(root + target))) return err("A file with this name already exists in this folder", 409);
    await moveR2(root + path, root + target);
    const display = displayName(nextName);
    const { data: rows } = await admin.from("task_attachments").update({ file_path: root + target, file_name: display })
      .eq("workspace_id", ctx.workspaceId).eq("storage", "r2").eq("file_path", root + path).select("task_id");
    await logOnTasks(admin, ctx, rows ?? [], "storage_renamed", { to: display });
    if (rows?.length) syncWorkspace(ctx.workspaceId);
    await assetsMoved(admin, ctx.workspaceId, [{ from: root + path, to: root + target, name: display }]);
    return NextResponse.json({ ok: true, path: target });
  }

  if (body.action === "rename_folder") {
    const folder = folderPath(body.path);
    const raw = typeof body.name === "string" ? body.name.trim() : "";
    if (!folder) return err("Choose a folder");
    if (!raw || /[/\\]/.test(raw)) return err("Enter a name without slashes");
    const parent = folder.split("/").filter(Boolean).slice(0, -1).join("/");
    const target = `${parent ? parent + "/" : ""}${clean(raw, 80)}/`;
    if (target === folder) return NextResponse.json({ ok: true, path: target });
    return relocate(admin, ctx, root, [folder], [], (key) => target + key.slice(root.length + folder.length), target);
  }

  if (body.action === "move") {
    const to = folderPath(body.to);
    if (to === null) return err("Choose a folder to move to");
    const files = (Array.isArray(body.files) ? body.files : []).map(filePath);
    const folders = (Array.isArray(body.folders) ? body.folders : []).map(folderPath);
    if (files.some((f: string | null) => !f) || folders.some((f: string | null) => !f)) return err("Invalid selection");
    if (!files.length && !folders.length) return err("Nothing selected");
    if (folders.some((f: string) => to.startsWith(f))) return err("A folder cannot be moved into itself");
    // A selected folder keeps its name inside the destination; a file keeps its own name.
    const mapKey = (key: string) => {
      const relKey = key.slice(root.length);
      const f = (folders as string[]).find((x) => relKey.startsWith(x));
      if (f) return to + f.split("/").filter(Boolean).pop() + "/" + relKey.slice(f.length);
      return to + relKey.split("/").pop();
    };
    return relocate(admin, ctx, root, folders as string[], files as string[], mapKey, to);
  }

  if (body.action === "delete") {
    const files = (Array.isArray(body.files) ? body.files : []).map(filePath);
    const folders = (Array.isArray(body.folders) ? body.folders : []).map(folderPath);
    if (files.some((f: string | null) => !f) || folders.some((f: string | null) => !f)) return err("Invalid selection");
    if (!files.length && !folders.length) return err("Nothing selected");
    const keys = new Set<string>((files as string[]).map((f) => root + f));
    for (const f of folders as string[]) {
      const { objects, truncated } = await listR2(root + f, MAX_CHANGED + 1, { markers: true });
      if (truncated || objects.length > MAX_CHANGED) return err(`A folder holds more than ${MAX_CHANGED} files. Delete its subfolders one at a time.`);
      objects.forEach((o) => keys.add(o.key));
    }
    if (keys.size > MAX_CHANGED) return err(`At most ${MAX_CHANGED} files can be deleted at once`);
    const failed = new Set(await deleteR2([...keys]));
    const gone = [...keys].filter((k) => !failed.has(k));
    // Task records stay, marked removed, so tasks and chats still show what was there.
    const touched: { task_id: string; file_name: string | null }[] = [];
    for (let i = 0; i < gone.length; i += 150) {
      const { data } = await admin.from("task_attachments").update({ purged_at: new Date().toISOString(), file_path: null })
        .eq("workspace_id", ctx.workspaceId).eq("storage", "r2").in("file_path", gone.slice(i, i + 150)).select("task_id, file_name");
      touched.push(...(data ?? []));
    }
    await logOnTasks(admin, ctx, touched, "storage_removed");
    if (touched.length) syncWorkspace(ctx.workspaceId);
    await assetsMoved(admin, ctx.workspaceId, gone.map((from) => ({ from })));
    return NextResponse.json({ ok: true, deleted: gone.length, failed: failed.size, task_files: touched.length });
  }

  return err("Unknown action");
}

/** Moves every object of the given folders/files to the key `mapKey` gives it. */
async function relocate(
  admin: SupabaseClient, ctx: AuthContext, root: string, folders: string[], files: string[],
  mapKey: (fullKey: string) => string, target: string,
) {
  const keys: string[] = files.map((f) => root + f);
  for (const f of folders) {
    const { objects, truncated } = await listR2(root + f, MAX_CHANGED + 1, { markers: true });
    if (truncated || objects.length > MAX_CHANGED) return err(`A folder holds more than ${MAX_CHANGED} files. Move its subfolders one at a time.`);
    if (!objects.length) return err("This folder is empty or no longer exists", 404);
    keys.push(...objects.map((o) => o.key));
  }
  if (keys.length > MAX_CHANGED) return err(`At most ${MAX_CHANGED} files can be moved at once`);
  const pairs = keys.map((k) => ({ from: k, to: root + mapKey(k) })).filter((p) => p.from !== p.to);
  if (!pairs.length) return NextResponse.json({ ok: true, moved: 0, failed: 0, path: target });

  // Never overwrite: refuse when anything already sits at a destination.
  const clash = (await Promise.all(pairs.slice(0, 200).map(async (p) => (await r2Exists(p.to)) ? p.to : null))).find(Boolean);
  if (clash) return err(`"${clash.slice(root.length)}" already exists. Rename one of them first.`, 409);

  const done: { from: string; to: string }[] = [];
  const failed = await inPool(pairs, async (p) => { await moveR2(p.from, p.to); done.push(p); });

  const touched: { task_id: string; file_name: string | null }[] = [];
  await inPool(done, async (p) => {
    const { data } = await admin.from("task_attachments").update({ file_path: p.to })
      .eq("workspace_id", ctx.workspaceId).eq("storage", "r2").eq("file_path", p.from).select("task_id, file_name");
    touched.push(...(data ?? []));
  });
  await logOnTasks(admin, ctx, touched, "storage_moved", { to: target.replace(/\/$/, "") || "the top folder" });
  if (touched.length) syncWorkspace(ctx.workspaceId);
  await assetsMoved(admin, ctx.workspaceId, done);
  return NextResponse.json({ ok: true, moved: done.length, failed, path: target });
}

/** One activity line per task the CEO's change touched. */
async function logOnTasks(
  admin: SupabaseClient, ctx: AuthContext, rows: { task_id: string; file_name?: string | null }[],
  action: "storage_removed" | "storage_renamed" | "storage_moved", extra: Record<string, unknown> = {},
) {
  const byTask = new Map<string, string[]>();
  for (const r of rows) byTask.set(r.task_id, [...(byTask.get(r.task_id) ?? []), r.file_name ?? "a file"]);
  if (!byTask.size) return;
  await admin.from("task_activity_log").insert([...byTask].map(([task_id, files]) => ({
    task_id, workspace_id: ctx.workspaceId, actor_id: ctx.userId, action, metadata: { files: files.slice(0, 20), count: files.length, ...extra },
  })));
}
