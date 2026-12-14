import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, writeAuditLog } from "../attendance/_lib/helpers";
import { HRMS_FEATURES } from "@/lib/hrms/features";
import { getHrmsFeatures } from "@/lib/hrms/settings";

const forbidden = () => NextResponse.json({ error: "Only a super admin can change HRMS settings" }, { status: 403 });

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return forbidden();
  return NextResponse.json({ features: await getHrmsFeatures(adminClient(), ctx.workspaceId) });
}

/** PATCH { feature, enabled }: switch an optional part on or off. */
export async function PATCH(request: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (ctx.role !== "super_admin") return forbidden();
  const body = await request.json().catch(() => ({}));
  const feature = HRMS_FEATURES.find((f) => f.key === body.feature);
  if (!feature || typeof body.enabled !== "boolean") return NextResponse.json({ error: "Unknown setting" }, { status: 400 });

  const admin = adminClient();
  const features = { ...(await getHrmsFeatures(admin, ctx.workspaceId)), [feature.key]: body.enabled };
  const { error } = await admin.from("hr_settings").upsert(
    { workspace_id: ctx.workspaceId, features, updated_by: ctx.userId, updated_at: new Date().toISOString() },
    { onConflict: "workspace_id" },
  );
  if (error) {
    const missing = /hr_settings/.test(error.message);
    return NextResponse.json({ error: missing ? "HRMS settings are not set up in the database yet. Run RUN-ME-63-hrms-attendance.sql in Supabase first." : error.message }, { status: 400 });
  }
  await writeAuditLog(admin, ctx.workspaceId, {
    entity_type: "hrms_settings", action: body.enabled ? "enabled" : "disabled", description: feature.label, performed_by: ctx.userId,
  });
  return NextResponse.json({ features });
}
