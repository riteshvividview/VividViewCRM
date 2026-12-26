import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { nextDay } from "@/lib/hrms/cycle";
import { adminClient, getAuthContext, isHR, isValidDateString, istToday } from "../../../../_lib/helpers";
import { ingestPunches, parseAttLog } from "../../../_lib/punches";
import { writeAuditLog } from "../../../_lib/sync-service";

export const maxDuration = 300;

/** The attendance log saved from the scanner to a USB stick. Form: file, from (YYYY-MM-DD, the last 90 days by default). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const admin = adminClient();
  const { data: device } = await admin.from("hr_biometric_devices").select("id, device_name").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!device) return NextResponse.json({ error: "Device not found" }, { status: 404 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Choose the attendance file first" }, { status: 400 });
  if (file.size > 4 * 1024 * 1024) return NextResponse.json({ error: "This file is larger than 4 MB. Split it and add the parts one by one." }, { status: 400 });
  const today = istToday();
  const asked = String(form?.get("from") ?? "");
  const from = isValidDateString(asked) ? asked : nextDay(today, -90);

  const { punches: all, unreadable } = parseAttLog(await file.text());
  if (!all.length) return NextResponse.json({ error: "No scans found in this file. On the scanner, download the attendance data; the file is usually called attlog.dat." }, { status: 400 });
  const punches = all.filter((p) => p.date >= from && p.date <= today);

  const startedAt = new Date().toISOString();
  const log = (fields: Record<string, unknown>) => admin.from("hr_biometric_sync_logs").insert({
    workspace_id: ctx.workspaceId, device_id: id, sync_type: "manual", started_at: startedAt, completed_at: new Date().toISOString(), triggered_by: ctx.userId, ...fields,
  });
  const stamp = (status: string) => {
    const now = new Date().toISOString();
    return admin.from("hr_biometric_devices").update({ last_sync_at: now, last_sync_status: status, updated_at: now }).eq("id", id);
  };
  try {
    const result = await ingestPunches(admin, ctx.workspaceId, id, punches, ctx.userId);
    const status = result.unknown.length || result.skipped_approved_payroll ? "partial" : "success";
    await Promise.all([
      log({
        status, records_fetched: result.scans, records_created: result.new_scans, records_updated: result.days,
        records_failed: unreadable + result.unknown.reduce((s, u) => s + u.scans, 0),
        error_message: [result.unknown.length ? `No employee for scanner IDs ${result.unknown.map((u) => u.pin).join(", ")}` : null, result.skipped_approved_payroll ? result.skipped_approved_payroll+" employee days retained as raw scans only due to approved payroll · "+result.protected_dates.slice(0,12).join(", ")+(result.protected_dates.length>12?" …":"") : null].filter(Boolean).join(" · ") || null,
      }),
      stamp(status),
      writeAuditLog(admin, ctx.workspaceId, {
        entity_type: "biometric_device", entity_id: id, action: "file_uploaded",
        description: `${result.scans} scans read from a file of "${device.device_name}" (${result.days} days)`, performed_by: ctx.userId,
      }),
    ]);
    return NextResponse.json({ ...result, unreadable });
  } catch (e) {
    const message = (e as Error).message;
    await Promise.all([log({ status: "failed", error_message: message }), stamp("failed")]);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
