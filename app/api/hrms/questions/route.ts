import { NextResponse } from "next/server";
import { adminClient, getAuthContext } from "../attendance/_lib/helpers";
import { notifyUsers } from "@/app/api/tasks/_lib/notify";
import { devOwner, hasFeature } from "@/lib/dev/server";
import { QUESTIONS_FEATURE, QUESTION_COLUMNS } from "@/lib/dev/questions";

/** Only people the developer switched the Questions tab on for. */
async function allowed() {
  const ctx = await getAuthContext();
  if (!ctx) return null;
  return (await hasFeature(adminClient(), ctx.userId, QUESTIONS_FEATURE)) ? ctx : null;
}
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

/** Open questions first, then the ones already answered. Closed ones are not shown. */
export async function GET() {
  const ctx = await allowed();
  if (!ctx) return notFound();
  const { data, error } = await adminClient().from("dev_questions").select(QUESTION_COLUMNS)
    .eq("workspace_id", ctx.workspaceId).in("status", ["open", "answered"]).order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Questions are not set up yet." }, { status: 400 });
  return NextResponse.json({ questions: (data ?? []).map(({ answered_by: _, ...q }) => q) });
}

/** POST { id, answer, note? }: answer (or change the answer to) a question. */
export async function POST(request: Request) {
  const ctx = await allowed();
  if (!ctx) return notFound();
  const db = adminClient();
  const b = await request.json().catch(() => ({}));
  const answer = String(b.answer ?? "").trim();
  const note = String(b.note ?? "").trim() || null;
  if (!answer || answer.length > 4000) return NextResponse.json({ error: "Pick an option or write an answer." }, { status: 400 });
  if (note && note.length > 4000) return NextResponse.json({ error: "The note is too long." }, { status: 400 });
  const { data: q } = await db.from("dev_questions").select("id, question, kind, options, allow_other, status").eq("id", String(b.id ?? "")).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!q || q.status === "closed") return NextResponse.json({ error: "This question is closed." }, { status: 404 });
  if (q.kind === "choice" && !q.allow_other && !(q.options as string[]).includes(answer)) return NextResponse.json({ error: "Pick one of the options." }, { status: 400 });
  const now = new Date().toISOString();
  const { error } = await db.from("dev_questions").update({ status: "answered", answer, note, answered_by: ctx.userId, answered_at: now, updated_at: now }).eq("id", q.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const owner = await devOwner(db);
  if (owner && owner !== ctx.userId) {
    const { data: me } = await db.from("profiles").select("full_name").eq("user_id", ctx.userId).maybeSingle();
    await notifyUsers(db, ctx.workspaceId, [owner], {
      type: "hr_request", title: `${me?.full_name ?? "The CEO"} answered your question`, body: `${q.question.slice(0, 120)}: ${answer.slice(0, 120)}`, entity_type: "dev_question", entity_id: q.id,
    }).catch(() => {});
  }
  return NextResponse.json({ ok: true });
}
