import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { clean, deleteR2, presignPut, r2Enabled, r2ObjectSize } from "@/app/api/tasks/_lib/files";
import { tableMissing } from "@/app/api/tasks/_lib/brand-assets";
import { audienceOf, pingAnnouncements, videoFolder, type AnnouncementRow } from "@/lib/announcements";
import { developer, hidden } from "../_lib";

const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const VIDEO_MAX = 1024 ** 3;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const dbBad = (e: { code?: string; message: string }) =>
  tableMissing(e) ? bad("Run RUN-ME-64-brand-assets-whats-new.sql in Supabase first.", 503) : bad(e.message);

/** Every announcement with who it is for and who clicked "Got it", plus teams to choose from. */
export async function GET() {
  const dev = await developer();
  if (!dev) return hidden();
  const admin = adminClient();
  const [{ data, error }, { data: teams }] = await Promise.all([
    admin.from("announcements").select("*").eq("workspace_id", dev.workspaceId).order("created_at", { ascending: false }),
    admin.from("teams").select("id, name").eq("workspace_id", dev.workspaceId).order("name"),
  ]);
  if (error) return dbBad(error);
  const list = await Promise.all(((data ?? []) as AnnouncementRow[]).map(async (a) => {
    const [people, seen] = await Promise.all([
      audienceOf(admin, a),
      admin.from("announcement_seen").select("user_id, seen_at").eq("announcement_id", a.id).order("seen_at"),
    ]);
    return {
      id: a.id, title: a.title, body: a.body, place: a.place, audience: a.audience, team_ids: a.team_ids, user_ids: a.user_ids,
      video: a.video_path ? { name: a.video_name, size: a.video_size } : null, created_at: a.created_at,
      people, seen: (seen.data ?? []).map((s) => ({ user_id: s.user_id as string, at: s.seen_at as string })),
    };
  }));
  return NextResponse.json({ teams: teams ?? [], announcements: list });
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)))] : []);

/** POST { action: "presign" | "create" | "delete" }. */
export async function POST(request: NextRequest) {
  const dev = await developer();
  if (!dev) return hidden();
  const admin = adminClient();
  const b = await request.json().catch(() => ({}));
  const folder = videoFolder(dev.workspaceId);

  if (b.action === "presign") {
    if (!r2Enabled()) return bad("File storage is not connected", 503);
    if (!VIDEO_TYPES.includes(b.mime)) return bad("Choose an MP4, WEBM or MOV video");
    if ((Number(b.size) || 0) > VIDEO_MAX) return bad("The video can be up to 1 GB");
    const { error } = await admin.from("announcements").select("id").limit(1);
    if (error) return dbBad(error);
    const path = `${folder}${crypto.randomUUID().slice(0, 8)}-${clean(text(b.file_name, 255) || "video", 120)}`;
    return NextResponse.json({ path, upload_url: await presignPut(path, b.mime) });
  }

  if (b.action === "create") {
    const video = typeof b.video_path === "string" && b.video_path ? b.video_path : null;
    if (video && (!video.startsWith(folder) || video.slice(folder.length).includes("/"))) return bad("Invalid video");
    // Checked before anything below may remove it: a video already in use is never touched.
    if (video && (await admin.from("announcements").select("id").eq("video_path", video).limit(1)).data?.length) return bad("This announcement is already published");
    const fail = async (res: NextResponse) => {
      if (video) await deleteR2([video]).catch(() => {}); // nothing points to it
      return res;
    };
    const title = text(b.title, 120);
    if (!title) return fail(bad("Write a title"));
    const audience = b.audience === "some" ? "some" : "all";
    const team_ids = audience === "some" ? ids(b.team_ids) : [], user_ids = audience === "some" ? ids(b.user_ids) : [];
    if (audience === "some" && !team_ids.length && !user_ids.length) return fail(bad("Choose at least one team or person"));
    const size = video ? await r2ObjectSize(video) : null;
    if (video && size === null) return bad("The video did not finish uploading, please try again");
    const { data, error } = await admin.from("announcements").insert({
      workspace_id: dev.workspaceId, title, body: text(b.body, 4000), place: text(b.place, 200) || null,
      audience, team_ids, user_ids, video_path: video, video_name: video ? text(b.video_name, 255) || "video" : null, video_size: size, created_by: dev.userId,
    }).select("*").single();
    if (error) return fail(dbBad(error));
    await pingAnnouncements([...(await audienceOf(admin, data as AnnouncementRow)), dev.userId]);
    return NextResponse.json({ ok: true, id: data.id });
  }

  if (b.action === "delete") {
    const { data: a, error } = await admin.from("announcements").select("*").eq("id", String(b.id ?? "")).eq("workspace_id", dev.workspaceId).maybeSingle();
    if (error) return dbBad(error);
    if (!a) return bad("Already deleted", 404);
    const row = a as AnnouncementRow;
    // The video goes first: if that fails the announcement stays, so it can be deleted again.
    if (row.video_path) {
      try { if ((await deleteR2([row.video_path])).length) throw new Error(); }
      catch { return bad("Could not delete the video from storage. Please try again."); }
    }
    const people = await audienceOf(admin, row);
    const { error: e } = await admin.from("announcements").delete().eq("id", row.id);
    if (e) return dbBad(e);
    await pingAnnouncements([...people, dev.userId]);
    return NextResponse.json({ ok: true });
  }
  return bad("Unknown action");
}
