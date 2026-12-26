import type { NextRequest } from "next/server";
import { adminClient, istToday } from "@/app/api/hrms/attendance/_lib/helpers";
import { ingestPunches, parseAttLog } from "@/app/api/hrms/attendance/biometric/_lib/punches";

/**
 * Receiver for ZKTeco scanners in "ADMS" (cloud server) mode. On the scanner:
 * Comm. > Cloud Server Setting > Server Address = this app's address.
 * The scanner calls /iclock/cdata, /iclock/getrequest and /iclock/devicecmd and expects short plain-text answers.
 *
 * Only a scanner whose serial number is saved under HRMS > Attendance > Scanner, with status Active, is accepted.
 * Scans from before the day it was added there are ignored: the scanner resends its whole memory once,
 * and old attendance is not wanted.
 */
export const maxDuration = 300;

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

async function deviceFor(serial: string) {
  if (!/^[A-Za-z0-9-]{4,40}$/.test(serial)) return null;
  const { data } = await adminClient().from("hr_biometric_devices")
    .select("id, workspace_id, device_name, status, created_at, created_by").eq("serial_number", serial).eq("status", "active").limit(2);
  // The same serial in two workspaces would be ambiguous: accept neither.
  return data?.length === 1 ? data[0] : null;
}

const touch = (id: string, status: string) => {
  const now = new Date().toISOString();
  return adminClient().from("hr_biometric_devices").update({ last_sync_at: now, last_sync_status: status, updated_at: now }).eq("id", id);
};

const kind = async (params: Promise<{ path: string[] }>) => (await params).path.join("/").replace(/\.aspx$/, "").toLowerCase();

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const serial = request.nextUrl.searchParams.get("SN") ?? "";
  const device = await deviceFor(serial);
  if (!device) return text("Unknown device", 404);
  if ((await kind(params)) === "cdata") {
    await touch(device.id, "connected");
    // First call: tells the scanner how to send. Realtime=1 sends each scan straight away.
    // TimeZone in minutes (330 = IST, +5:30). The K40 Pro read "5.5" as 5 hours and set its clock
    // 30 minutes back; leaving it out kept that wrong zone, so the right one has to be sent.
    return text([
      `GET OPTION FROM: ${serial}`, "ATTLOGStamp=None", "OPERLOGStamp=9999", "ATTPHOTOStamp=9999", "ErrorDelay=60", "Delay=30",
      "TransTimes=00:00;14:05", "TransInterval=1", "TransFlag=TransData AttLog", "TimeZone=330", "Realtime=1", "Encrypt=None",
    ].join("\n"));
  }
  // getrequest: we never send commands to the scanner.
  return text("OK");
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const sp = request.nextUrl.searchParams;
  const serial = sp.get("SN") ?? "";
  const device = await deviceFor(serial);
  if (!device) return text("Unknown device", 404);
  const body = await request.text();
  if ((await kind(params)) !== "cdata" || (sp.get("table") ?? "").toUpperCase() !== "ATTLOG") return text("OK");

  const { punches: all } = parseAttLog(body);
  const lines = body.split(/\r?\n/).filter((l) => l.trim()).length;
  const since = new Date(new Date(device.created_at).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
  const today = istToday();
  const punches = all.filter((p) => p.date >= since && p.date <= today);
  const admin = adminClient();
  const startedAt = new Date().toISOString();
  try {
    if (punches.length) {
      const r = await ingestPunches(admin, device.workspace_id, device.id, punches, device.created_by);
      await admin.from("hr_biometric_sync_logs").insert({
        workspace_id: device.workspace_id, device_id: device.id, sync_type: "scheduled", started_at: startedAt, completed_at: new Date().toISOString(),
        status: r.unknown.length || r.skipped_approved_payroll ? "partial" : "success", records_fetched: r.scans, records_created: r.new_scans, records_updated: r.days,
        records_failed: r.unknown.reduce((s, u) => s + u.scans, 0),
        error_message: [r.unknown.length ? `No employee for scanner IDs ${r.unknown.map((u) => u.pin).join(", ")}` : null, r.skipped_approved_payroll ? r.skipped_approved_payroll+" employee days retained as raw scans only due to approved payroll · "+r.protected_dates.slice(0,12).join(", ")+(r.protected_dates.length>12?" …":"") : null].filter(Boolean).join(" · ") || null,
      });
      await touch(device.id, r.unknown.length || r.skipped_approved_payroll ? "partial" : "success");
    } else await touch(device.id, "connected");
    // The scanner counts what was taken; old scans we skipped count as taken too, so they aren't sent again.
    return text(`OK: ${lines}`);
  } catch (e) {
    await admin.from("hr_biometric_sync_logs").insert({
      workspace_id: device.workspace_id, device_id: device.id, sync_type: "scheduled", started_at: startedAt, completed_at: new Date().toISOString(),
      status: "failed", records_fetched: all.length, records_created: 0, records_updated: 0, records_failed: all.length, error_message: (e as Error).message,
    });
    await touch(device.id, "failed");
    // An error makes the scanner keep the scans and try again later.
    return text("ERROR", 500);
  }
}
