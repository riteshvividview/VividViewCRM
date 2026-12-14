import type { SupabaseClient } from "@supabase/supabase-js";
import { broadcast, userChannel } from "@/app/api/tasks/_lib/notify";

/** "New Feature" announcements: written in the developer console, shown to their audience until "Got it". */
export interface AnnouncementRow {
  id: string; workspace_id: string; title: string; body: string; place: string | null;
  audience: "all" | "some"; team_ids: string[]; user_ids: string[];
  video_path: string | null; video_name: string | null; video_size: number | null; created_at: string;
}

/** Videos stay outside the workspace folder, so they never mix with task files or their clean-up. */
export const videoFolder = (workspaceId: string) => `_announcements/${workspaceId}/`;

/** Active people an announcement is for. Read fresh, so someone who joins a chosen team sees it too. */
export async function audienceOf(admin: SupabaseClient, a: Pick<AnnouncementRow, "workspace_id" | "audience" | "team_ids" | "user_ids">): Promise<string[]> {
  const [{ data: people }, teams] = await Promise.all([
    admin.from("profiles").select("user_id").eq("workspace_id", a.workspace_id).eq("disabled", false),
    a.audience === "some" && a.team_ids.length ? admin.from("team_members").select("user_id").in("team_id", a.team_ids) : { data: [] as { user_id: string }[] },
  ]);
  const all = (people ?? []).map((p) => p.user_id as string);
  if (a.audience === "all") return all;
  const chosen = new Set([...a.user_ids, ...(teams.data ?? []).map((t) => t.user_id as string)]);
  return all.filter((id) => chosen.has(id));
}

/** Open apps of these people re-read their announcements at once. */
export const pingAnnouncements = (userIds: (string | null | undefined)[]) =>
  broadcast([...new Set(userIds.filter((x): x is string => !!x))].map((id) => ({ topic: userChannel(id), event: "announce" })));

/** This person's announcements, newest first (empty until migration 64 has run). */
export async function announcementsFor(admin: SupabaseClient, workspaceId: string, userId: string): Promise<AnnouncementRow[]> {
  const { data, error } = await admin.from("announcements").select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(50);
  if (error || !data?.length) return [];
  const rows = data as AnnouncementRow[];
  if (rows.every((a) => a.audience === "all")) return rows;
  const { data: mine } = await admin.from("team_members").select("team_id").eq("user_id", userId);
  const teams = new Set((mine ?? []).map((t) => t.team_id as string));
  return rows.filter((a) => a.audience === "all" || a.user_ids.includes(userId) || a.team_ids.some((t) => teams.has(t)));
}
