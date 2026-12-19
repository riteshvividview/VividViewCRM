import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isProtectedUser, PROTECTED_MESSAGE } from "@/lib/dev/server";
import { adminClient, forbidden, getCeo, notFound, targetProfile } from "../../_lib/access";
import { removePerson } from "../../_lib/remove";

/** GET — what the confirmation should mention: their unfinished tasks. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ceo = await getCeo();
  if (!ceo) return forbidden();
  const { id } = await params;
  const db = adminClient();
  if (!(await targetProfile(db, ceo, id))) return notFound();
  const { count } = await db.from("tasks").select("id, task_assignees!inner(user_id)", { count: "exact", head: true })
    .eq("workspace_id", ceo.workspaceId).eq("task_assignees.user_id", id).is("completed_at", null).is("deleted_at", null);
  return NextResponse.json({ open_tasks: count ?? 0 });
}

/** DELETE — removes someone from User Management. Their work and HRMS record stay (see _lib/remove.ts). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ceo = await getCeo();
    if (!ceo) return forbidden();
    const { id } = await params;
    if (id === ceo.userId) return NextResponse.json({ error: "You cannot remove your own account" }, { status: 400 });
    const db = adminClient();
    if (!(await targetProfile(db, ceo, id))) return notFound();
    if (await isProtectedUser(db, id)) return NextResponse.json({ error: PROTECTED_MESSAGE }, { status: 400 });
    const { data: u } = await db.auth.admin.getUserById(id);
    if (!u.user) return notFound();

    const result = await removePerson(db, ceo, u.user);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ success: true, kept: result.kept });
  } catch (err) {
    console.error("DELETE /api/users/[id]/remove error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
