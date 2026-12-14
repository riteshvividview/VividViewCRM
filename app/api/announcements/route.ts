import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { caller } from "@/app/api/dev/_lib";
import { devOwner } from "@/lib/dev/server";
import { announcementsFor, pingAnnouncements } from "@/lib/announcements";

/** What's new for the signed-in person, with whether they clicked "Got it". */
export async function GET() {
  const me = await caller();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  const rows = await announcementsFor(admin, me.workspaceId, me.userId);
  const { data: seen, error } = rows.length
    ? await admin.from("announcement_seen").select("announcement_id").eq("user_id", me.userId).in("announcement_id", rows.map((r) => r.id))
    : { data: [], error: null };
  if (error) return NextResponse.json({ error: error.message }, { status: 400 }); // never show a confirmed one again by mistake
  const done = new Set((seen ?? []).map((s) => s.announcement_id));
  return NextResponse.json({
    announcements: rows.map((a) => ({ id: a.id, title: a.title, body: a.body, place: a.place, video: !!a.video_path, created_at: a.created_at, seen: done.has(a.id) })),
  });
}

/** POST { id }: "Got it". */
export async function POST(request: NextRequest) {
  const me = await caller();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await request.json().catch(() => ({}));
  const admin = adminClient();
  const a = (await announcementsFor(admin, me.workspaceId, me.userId)).find((x) => x.id === id);
  if (!a) return NextResponse.json({ ok: true }); // deleted meanwhile: nothing left to confirm
  const { error } = await admin.from("announcement_seen").upsert({ announcement_id: a.id, user_id: me.userId }, { onConflict: "announcement_id,user_id", ignoreDuplicates: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  // Their other open tabs close it, and the developer's list updates.
  await pingAnnouncements([me.userId, await devOwner(admin)]);
  return NextResponse.json({ ok: true });
}
