import { NextResponse } from "next/server";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { tableMissing } from "@/app/api/tasks/_lib/brand-assets";
import { developer, hidden } from "../_lib";

/** The latest 200 "Created by" changes. Developer console owner only. */
export async function GET() {
  const dev = await developer();
  if (!dev) return hidden();
  const { data, error } = await adminClient().from("task_creator_changes")
    .select("id, task_id, task_title, from_name, to_name, changed_by_name, changed_at")
    .eq("workspace_id", dev.workspaceId).order("changed_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: tableMissing(error) ? "Run RUN-ME-66-creator-changes.sql in Supabase first." : error.message }, { status: tableMissing(error) ? 503 : 400 });
  return NextResponse.json({ changes: data ?? [] });
}
