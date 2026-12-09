"use client";

import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faSpinner } from "@fortawesome/free-solid-svg-icons";

/** How many of a long list to draw: starts at `step`, grows by `step` each time `more()` is called. */
export function useShown(step: number) {
  const [n, setN] = useState(step);
  return [n, () => setN((x) => x + step)] as const;
}

/**
 * Put at the end of a long list. When it scrolls into view it shows a spinner and asks for more
 * (more cards drawn, or older tasks downloaded). Nothing shows when there is nothing more.
 */
export function LoadOnScroll({ more, onMore, as = "div", colSpan }: { more: boolean; onMore: () => void | Promise<unknown>; as?: "div" | "tr"; colSpan?: number }) {
  const ref = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const onMoreRef = useRef(onMore); onMoreRef.current = onMore;
  const [round, setRound] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !more || busy) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      setBusy(true);
      // A short moment so the spinner is seen, then the next part.
      setTimeout(async () => {
        try { await onMoreRef.current(); } finally { setBusy(false); setRound((r) => r + 1); }
      }, 150);
    }, { rootMargin: "0px 0px 200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, busy, round]);
  if (!more) return null;
  const spin = <span className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">{busy && <><FontAwesomeIcon icon={faSpinner} spin className="h-3 w-3" />Loading…</>}</span>;
  if (as === "tr") return <tr ref={(e) => { ref.current = e; }}><td colSpan={colSpan}>{spin}</td></tr>;
  return <div ref={(e) => { ref.current = e; }} className="min-h-6">{spin}</div>;
}
