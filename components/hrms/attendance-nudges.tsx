"use client";

import { useEffect } from "react";

/** While the app is open, asks the server once a minute whether a clock-out or new-leave notice is due. */
export function AttendanceNudges() {
  useEffect(() => {
    const ping = () => { if (document.visibilityState === "visible") fetch("/api/hrms/attendance/nudges", { method: "POST" }).catch(() => {}); };
    ping();
    const t = setInterval(ping, 60000);
    document.addEventListener("visibilitychange", ping);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", ping); };
  }, []);
  return null;
}
