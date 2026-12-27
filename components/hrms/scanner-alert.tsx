"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "@/components/shared/fa-icons";

type Device = { id: string; device_name: string; status: string; last_seen_at?: string | null };

/** Office hours in India time: Monday to Saturday (2nd and 4th Saturdays off), 9:30 am to 7:30 pm. */
function officeHours(now: Date) {
  const ist = new Date(now.getTime() + 5.5 * 3600000);
  const day = ist.getUTCDay(), mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (day === 0) return false;
  if (day === 6 && [2, 4].includes(Math.ceil(ist.getUTCDate() / 7))) return false;
  return mins >= 570 && mins <= 1170;
}

/** Tells HR when a scanner has gone quiet during office hours, so scans aren't lost silently. */
export function ScannerAlert() {
  const [offline, setOffline] = useState<Device[]>([]);
  useEffect(() => {
    let stop = false;
    const check = () => fetch("/api/hrms/attendance/biometric/devices").then((r) => r.ok ? r.json() : { devices: [] }).then((j) => {
      if (stop) return;
      const now = new Date();
      // Only after SQL 83 adds last_seen_at; before that the field is missing and nothing is shown.
      const quiet = (j.devices ?? []).filter((d: Device) => d.status === "active" && d.last_seen_at !== undefined &&
        (!d.last_seen_at || now.getTime() - Date.parse(d.last_seen_at) > 3 * 60000));
      setOffline(officeHours(now) ? quiet : []);
    }).catch(() => {});
    check();
    const t = setInterval(check, 60000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  if (!offline.length) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        {offline.map((d) => d.device_name).join(", ")} {offline.length === 1 ? "is" : "are"} offline
        {offline[0].last_seen_at ? ` since ${new Date(offline[0].last_seen_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}.
        {" "}Scans stay on the scanner and arrive when it reconnects. Check its power and Wi-Fi.{" "}
        <Link href="/dashboard/hrms/attendance/biometric" className="font-medium underline">Open scanner</Link>
      </p>
    </div>
  );
}
