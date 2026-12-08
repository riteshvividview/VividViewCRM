"use client";

/**
 * A steady clock. Browsers slow normal timers down to once a minute in tabs left in the background,
 * which would freeze the game for everyone when the host looks at another tab; a worker's timer keeps going.
 */
export function ticker(ms: number, fn: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: "text/javascript" }));
    const w = new Worker(url);
    let spare: ReturnType<typeof setInterval> | null = null;
    w.onmessage = fn;
    w.onerror = () => { spare ??= setInterval(fn, ms); };
    return () => { w.terminate(); URL.revokeObjectURL(url); if (spare) clearInterval(spare); };
  } catch {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }
}
