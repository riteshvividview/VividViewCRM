import { NextResponse } from "next/server";
import { adminClient, getAuthContext, isHR } from "../attendance/_lib/helpers";

const clean = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");

/** Roles to pick from: the saved list plus any role someone already has. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const db = adminClient();
  const [saved, used] = await Promise.all([
    db.from("hr_designations").select("id,name").eq("workspace_id", ctx.workspaceId),
    db.from("hr_employees").select("designation").eq("workspace_id", ctx.workspaceId).not("designation", "is", null).limit(2000),
  ]);
  if (saved.error) return NextResponse.json({ error: "Roles need setup 90.", items: [] }, { status: 503 });
  const counts = new Map<string, number>();
  for (const r of used.data ?? []) { const k = clean(r.designation).toLowerCase(); if (k) counts.set(k, (counts.get(k) ?? 0) + 1); }
  const items = (saved.data ?? []).map((r) => ({ id: r.id, name: r.name, people: counts.get(r.name.toLowerCase()) ?? 0 }));
  const have = new Set(items.map((i) => i.name.toLowerCase()));
  for (const r of used.data ?? []) {
    const n = clean(r.designation);
    if (n && !have.has(n.toLowerCase())) { have.add(n.toLowerCase()); items.push({ id: "", name: n, people: counts.get(n.toLowerCase()) ?? 0 }); }
  }
  items.sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const name = clean((await req.json().catch(() => ({}))).name);
  if (name.length < 2 || name.length > 80) return NextResponse.json({ error: "Enter a role name (2 to 80 letters)" }, { status: 400 });
  const db = adminClient();
  const { data: list } = await db.from("hr_designations").select("id,name").eq("workspace_id", ctx.workspaceId);
  const same = (list ?? []).find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (same) return NextResponse.json({ item: same });
  const { data, error } = await db.from("hr_designations").insert({ workspace_id: ctx.workspaceId, name }).select("id,name").single();
  if (error) return NextResponse.json({ error: error.code === "42P01" ? "Roles need setup 90." : "Could not add the role" }, { status: 400 });
  return NextResponse.json({ item: data });
}

/** Removes a role from the list. People who have it keep it. */
export async function DELETE(req: Request) {
  const ctx = await getAuthContext();
  if (!ctx || !isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Pick a role" }, { status: 400 });
  const { error } = await adminClient().from("hr_designations").delete().eq("workspace_id", ctx.workspaceId).eq("id", id);
  if (error) return NextResponse.json({ error: "Could not remove the role" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
