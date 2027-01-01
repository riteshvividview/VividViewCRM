"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { useShellProfile } from "@/lib/supabase/profile-context";

/** Window event fired when attendance changed anywhere in the workspace (a punch, reason, excuse, correction, leave). */
export const HRMS_LIVE = "hrms:live";

/**
 * Listens on the workspace's HRMS channel (app/api/hrms/attendance/_lib/live.ts) and fires HRMS_LIVE,
 * so open screens re-read their data. Bursts (the scanner, "Excuse all") become one refresh.
 */
export function HrmsLive() {
  const ws = useShellProfile()?.workspace_id;
  useEffect(() => {
    if (!ws) return;
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => { clearTimeout(timer); timer = setTimeout(() => window.dispatchEvent(new Event(HRMS_LIVE)), 700); };
    const channel = supabase.channel(`hrms-sync:${ws}`).on("broadcast", { event: "attendance" }, fire).subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [ws]);
  return null;
}

/** Runs `reload` whenever attendance changes live. Keeps the latest `reload` without re-subscribing. */
export function useHrmsLive(reload: () => unknown) {
  const ref = useRef(reload);
  useEffect(() => { ref.current = reload; });
  useEffect(() => {
    // A hidden tab catches up when it's shown again.
    let missed = false;
    const on = () => { if (document.visibilityState === "visible") ref.current(); else missed = true; };
    const shown = () => { if (missed && document.visibilityState === "visible") { missed = false; ref.current(); } };
    window.addEventListener(HRMS_LIVE, on);
    document.addEventListener("visibilitychange", shown);
    return () => { window.removeEventListener(HRMS_LIVE, on); document.removeEventListener("visibilitychange", shown); };
  }, []);
}
