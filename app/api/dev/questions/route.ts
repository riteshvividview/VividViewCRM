import { NextResponse } from "next/server";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { notifyUsers } from "@/app/api/tasks/_lib/notify";
import { allFeatures, featureOn } from "@/lib/dev/server";
import { QUESTIONS_FEATURE, QUESTION_COLUMNS } from "@/lib/dev/questions";
import { developer, hidden } from "../_lib";

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

/** The developer's questions for the CEO, with answers. */
export async function GET() {
  const dev = await developer();
  if (!dev) return hidden();
  const db = adminClient();
  const { data, error } = await db.from("dev_questions").select(QUESTION_COLUMNS).eq("workspace_id", dev.workspaceId).order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: /dev_questions/.test(error.message) ? "Run RUN-ME-81-ceo-questions.sql in Supabase first." : error.message }, { status: 400 });
  const ids = [...new Set((data ?? []).map((q) => q.answered_by).filter(Boolean))] as string[];
  const { data: names } = ids.length ? await db.from("profiles").select("user_id, full_name").in("user_id", ids) : { data: [] };
  const name = new Map((names ?? []).map((p) => [p.user_id, p.full_name]));
  return NextResponse.json({ questions: (data ?? []).map((q) => ({ ...q, answered_by_name: q.answered_by ? name.get(q.answered_by) ?? null : null })) });
}

/**
 * POST { action: "ask", question, details?, kind, options?, allow_other? }
 *      { action: "close" | "reopen" | "delete", id }
 */
export async function POST(request: Request) {
  const dev = await developer();
  if (!dev) return hidden();
  const db = adminClient();
  const b = await request.json().catch(() => ({}));
  const now = new Date().toISOString();

  if (b.action === "ask") {
    const question = String(b.question ?? "").trim();
    const details = String(b.details ?? "").trim() || null;
    const kind = b.kind === "text" ? "text" : "choice";
    const options = kind === "choice" ? [...new Set((Array.isArray(b.options) ? b.options : []).map((o: unknown) => String(o).trim()).filter(Boolean))] as string[] : [];
    if (question.length < 3 || question.length > 500) return bad("Write a question (3 to 500 characters).");
    if (details && details.length > 4000) return bad("Details are too long.");
    if (kind === "choice" && (options.length < 2 || options.length > 8)) return bad("Give 2 to 8 options.");
    if (options.some((o) => o.length > 200)) return bad("Keep each option under 200 characters.");
    const { data, error } = await db.from("dev_questions").insert({
      workspace_id: dev.workspaceId, question, details, kind, options, allow_other: kind === "choice" ? b.allow_other !== false : false, created_by: dev.userId,
    }).select("id").single();
    if (error) return bad(error.message);
    // Tell the people the tab is on for (only when it is on).
    const f = (await allFeatures(db)).find((x) => x.key === QUESTIONS_FEATURE);
    if (f?.enabled) {
      const { data: people } = await db.from("profiles").select("user_id").eq("workspace_id", dev.workspaceId).eq("disabled", false);
      const to = (people ?? []).map((p) => p.user_id as string).filter((id) => id !== dev.userId && featureOn(f, id));
      await notifyUsers(db, dev.workspaceId, to, { type: "hr_request", title: "A question for you", body: question.slice(0, 200), entity_type: "ceo_question", entity_id: data.id }).catch(() => {});
    }
    return NextResponse.json({ id: data.id });
  }

  const id = String(b.id ?? "");
  if (!id) return bad("Which question?");
  if (b.action === "delete") {
    const { error } = await db.from("dev_questions").delete().eq("id", id).eq("workspace_id", dev.workspaceId);
    return error ? bad(error.message) : NextResponse.json({ ok: true });
  }
  if (b.action === "close" || b.action === "reopen") {
    const patch = b.action === "close" ? { status: "closed", updated_at: now } : { status: "open", answer: null, note: null, answered_by: null, answered_at: null, updated_at: now };
    const { error } = await db.from("dev_questions").update(patch).eq("id", id).eq("workspace_id", dev.workspaceId);
    return error ? bad(error.message) : NextResponse.json({ ok: true });
  }
  return bad("Unknown action");
}
