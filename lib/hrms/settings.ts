import type { SupabaseClient } from "@supabase/supabase-js";
import { HRMS_FEATURES } from "./features";

/** Which optional HRMS parts are on. Falls back to the defaults before RUN-ME-63 or when nothing was saved. */
export async function getHrmsFeatures(admin: SupabaseClient, workspaceId: string): Promise<Record<string, boolean>> {
  const { data } = await admin.from("hr_settings").select("features").eq("workspace_id", workspaceId).maybeSingle();
  const saved = (data?.features ?? {}) as Record<string, unknown>;
  return Object.fromEntries(HRMS_FEATURES.map((f) => [f.key, typeof saved[f.key] === "boolean" ? (saved[f.key] as boolean) : f.defaultOn]));
}
