"use client";

import { useEffect, useState } from "react";

/** Fired after a leave request was sent or decided on this page, so counters re-read. */
export const LEAVES_CHANGED = "hrms:leaves";

/** Leave requests waiting for me. Re-read when a notification arrives or a request is decided. */
export function usePendingLeaves(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) { setCount(0); return; }
    let alive = true;
    const load = () => fetch("/api/hrms/leaves").then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j) setCount(j.pending ?? 0); }).catch(() => {});
    load();
    window.addEventListener("vv:notification", load);
    window.addEventListener(LEAVES_CHANGED, load);
    return () => { alive = false; window.removeEventListener("vv:notification", load); window.removeEventListener(LEAVES_CHANGED, load); };
  }, [enabled]);
  return count;
}
