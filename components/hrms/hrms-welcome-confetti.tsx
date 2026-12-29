"use client";

import { useEffect, useRef, useState } from "react";
import Confetti from "react-confetti";

/** HRMS opened to everyone on 30 Dec 2026: a one-time confetti burst over the HRMS area the first time each person opens it. Stops on its own after this date. */
const SHOW_UNTIL = "2027-01-31";

export function HrmsWelcomeConfetti({ userId }: { userId?: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!userId || new Date().toISOString().slice(0, 10) > SHOW_UNTIL) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const key = `vivi-hrms-welcome:${userId}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { return; }
    const el = box.current?.parentElement;
    if (el) setSize({ w: el.clientWidth, h: Math.max(el.clientHeight, window.innerHeight * 0.7) });
  }, [userId]);
  return (
    <div ref={box} aria-hidden className="pointer-events-none absolute inset-0 z-[60] overflow-hidden">
      {size && (
        <Confetti
          width={size.w} height={size.h}
          recycle={false} numberOfPieces={350} gravity={0.22}
          colors={["#6d28d9", "#8b5cf6", "#ec4899", "#facc15", "#f97316", "#22c55e", "#ffffff"]}
          onConfettiComplete={() => setSize(null)}
        />
      )}
    </div>
  );
}
