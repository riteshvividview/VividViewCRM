import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clean } from "./files";
import { broadcast } from "./notify";
import { syncChannel } from "./helpers";

/**
 * Brand Assets: files, one logo and a colour palette per brand. Stored in
 * "Brand/Brand Assets/…" and never cleaned up automatically.
 */
export const ASSETS_FOLDER = "Brand Assets";
export const NOT_READY = "Brand Assets is not set up yet. Run RUN-ME-64-brand-assets-whats-new.sql in Supabase first.";

export const assetFolder = (workspaceId: string, brand: string) => `${workspaceId}/${clean(brand)}/${ASSETS_FOLDER}/`;

/** The tables are missing until migration 64 has run. */
export const tableMissing = (e: { code?: string } | null | undefined) => e?.code === "PGRST205" || e?.code === "42P01";

/** Tells every open Tasks screen that a brand's assets changed (only that brand re-reads them). */
export function syncAssets(workspaceId: string, projectId: string, logo = false) {
  after(() => broadcast([{ topic: syncChannel(workspaceId), event: "assets", payload: { project_id: projectId, logo } }]));
}

/** Logo of each brand that has one: project id → asset id. */
export async function brandLogos(admin: SupabaseClient, workspaceId: string): Promise<Map<string, string>> {
  const { data } = await admin.from("brand_assets").select("id, project_id").eq("workspace_id", workspaceId).eq("kind", "logo");
  return new Map((data ?? []).map((a) => [a.project_id as string, a.id as string]));
}

/**
 * Which stored keys belong to Brand Assets. Anything inside a brand's assets folder counts,
 * plus files the CEO moved elsewhere on the Storage page.
 */
export async function assetChecker(admin: SupabaseClient, workspaceId: string): Promise<(key: string) => boolean> {
  const known = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from("brand_assets").select("file_path").eq("workspace_id", workspaceId).order("id").range(from, from + 999);
    if (error && !tableMissing(error)) throw new Error(error.message); // never guess: the answer decides what may be deleted
    for (const r of data ?? []) known.add(r.file_path as string);
    if ((data ?? []).length < 1000) break;
  }
  return (key) => known.has(key) || key.split("/")[2] === ASSETS_FOLDER;
}

/** Keeps the records right after files were moved, renamed (to) or deleted (no to) on the Storage page. */
export async function assetsMoved(admin: SupabaseClient, workspaceId: string, files: { from: string; to?: string; name?: string }[]) {
  const touched = new Map<string, boolean>();
  for (let i = 0; i < files.length; i += 150) {
    const part = files.slice(i, i + 150);
    const { data } = await admin.from("brand_assets").select("id, project_id, kind, file_path").eq("workspace_id", workspaceId).in("file_path", part.map((f) => f.from));
    for (const a of data ?? []) {
      const f = part.find((x) => x.from === a.file_path)!;
      if (f.to) await admin.from("brand_assets").update({ file_path: f.to, ...(f.name ? { file_name: f.name } : {}) }).eq("id", a.id);
      else await admin.from("brand_assets").delete().eq("id", a.id);
      touched.set(a.project_id, (touched.get(a.project_id) ?? false) || a.kind === "logo");
    }
  }
  for (const [id, logo] of touched) syncAssets(workspaceId, id, logo);
}
