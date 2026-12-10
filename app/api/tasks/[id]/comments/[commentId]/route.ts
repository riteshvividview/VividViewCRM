import { heldResponse } from "../../../_lib/hold";
import { NextResponse, after } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR, readOnlyResponse, syncWorkspace } from "../../../_lib/helpers";
import { canAccessTask } from "../../../_lib/teams";
import { broadcast } from "../../../_lib/notify";
import { removeFiles, type FileStore } from "../../../_lib/files";

/**
 * Deletes a chat message for good: the message, its files and its mentions. Only the author or
 * HR/admin can delete. Nothing is logged, so the chat shows no trace of it.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; commentId: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.readOnly) return readOnlyResponse();
  syncWorkspace(ctx.workspaceId, () => ({ tasks: [id] }));

  const { id, commentId } = await params;
  { const held = await heldResponse(id); if (held) return held; } // on hold: no changes until it is resumed
  const admin = adminClient();

  const { data: comment } = await admin
    .from("task_comments")
    .select("id, author_id, attachment_ids, deleted_at")
    .eq("id", commentId)
    .eq("task_id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (!comment || !(await canAccessTask(admin, ctx, id))) return NextResponse.json({ error: "Comment not found" }, { status: 404 });

  if (comment.author_id !== ctx.userId && !isHR(ctx.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { error } = await admin.from("task_comments").delete().eq("id", commentId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Its files go too (chat uploads only). Its mentions go with the row.
  const fileIds = (comment.attachment_ids ?? []) as string[];
  if (fileIds.length) {
    const { data: files } = await admin.from("task_attachments").select("id, storage, file_path").eq("task_id", id).eq("kind", "chat").in("id", fileIds);
    if (files?.length) {
      await removeFiles(admin, files as { file_path: string | null; storage: FileStore }[]);
      await admin.from("task_attachments").delete().in("id", files.map((f) => f.id));
    }
  }
  after(() => broadcast([{ topic: `task-chat:${id}`, event: "deleted", payload: { id: commentId } }]));

  return NextResponse.json({ success: true });
}
