"use client";

import { useEffect, useRef, useState } from "react";
import Confetti from "react-confetti";

/** HRMS opened to everyone on 29 Dec 2026: confetti inside the HRMS card on the launcher until each person opens HRMS once. Stops on its own after this date. */
const SHOW_UNTIL = "2027-01-31";

/** Called when they open HRMS from the card: no more confetti after that. */
export function markHrmsWelcomed(userId?: string | null) {
  try { if (userId) localStorage.setItem(`vivi-hrms-welcome:${userId}`, "1"); } catch {}
}

export function HrmsWelcomeConfetti({ userId }: { userId?: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!userId || new Date().toISOString().slice(0, 10) > SHOW_UNTIL) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const key = `vivi-hrms-welcome:${userId}`;
    try { if (localStorage.getItem(key)) return; } catch { return; }
    const el = box.current?.parentElement;
    if (el) setSize({ w: el.clientWidth, h: el.clientHeight });
  }, [userId]);
  return (
    <div ref={box} aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {size && (
        <Confetti
          width={size.w} height={size.h}
          recycle={false} numberOfPieces={120} gravity={0.12}
          colors={["#6d28d9", "#8b5cf6", "#ec4899", "#facc15", "#f97316", "#22c55e", "#ffffff"]}
          onConfettiComplete={() => setSize(null)}
        />
      )}
    </div>
  );
}
