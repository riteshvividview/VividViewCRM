"use client";

import { useEffect, useState } from "react";

/** How many tasks this person can see are on hold, for the sidebar badge. Follows live task changes. */
export function useHoldCount(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await fetch("/api/tasks/hold?count=1", { cache: "no-store" });
        const json = await res.json();
        if (!cancelled && res.ok) setCount(Number(json.count) || 0);
      } catch {}
    };
    // Many changes can arrive at once: ask once, a moment after the last one.
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 1500); };
    void load();
    window.addEventListener("tasks:sync", later);
    window.addEventListener("tasks:hold", later);
    return () => { cancelled = true; clearTimeout(timer); window.removeEventListener("tasks:sync", later); window.removeEventListener("tasks:hold", later); };
  }, [enabled]);
  return count;
}
