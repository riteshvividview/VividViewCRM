import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { presignR2, r2Enabled } from "@/app/api/tasks/_lib/files";
import { caller } from "@/app/api/dev/_lib";
import { isDeveloper } from "@/lib/dev/server";
import { announcementsFor } from "@/lib/announcements";

/** Plays the announcement's video, for the people it is meant for (and the developer). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = adminClient();
  let path = (await announcementsFor(admin, me.workspaceId, me.userId)).find((a) => a.id === id)?.video_path;
  if (!path && (await isDeveloper(admin, me.userId))) {
    path = (await admin.from("announcements").select("video_path").eq("id", id).eq("workspace_id", me.workspaceId).maybeSingle()).data?.video_path;
  }
  if (!path || !r2Enabled()) return NextResponse.json({ error: "No video" }, { status: 404 });
  return NextResponse.redirect(await presignR2(path, undefined, 6 * 3600), { status: 302, headers: { "Cache-Control": "no-store" } });
}
