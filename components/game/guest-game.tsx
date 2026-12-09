"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { stopSounds } from "@/lib/game/sound";
import { Gamepad2, PaintBrush } from "@/components/shared/fa-icons";
import { DrawGuess } from "./draw-guess";
import { GameGuard } from "./game-guard";

const ART = "/games/draw-guess";

/** A guest types a name to join. */
export function GuestJoin({ token }: { token: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await fetch("/api/game/guest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, name }) }).catch(() => null);
    if (r?.ok) { router.refresh(); return; }
    const j = await r?.json().catch(() => ({}));
    setError(r?.status === 404 ? "This link isn't working right now." : j?.error ?? "Could not join. Try again.");
    setBusy(false);
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-violet-100 bg-cover bg-center p-4" style={{ backgroundImage: `url(${ART}/lobby-bg.webp)` }}>
      <form onSubmit={join} className="w-full max-w-sm rounded-2xl bg-background/90 p-6 text-center shadow-2xl backdrop-blur">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${ART}/round-start.webp`} alt="" className="mx-auto mb-2 h-28" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        <h1 className="flex items-center justify-center gap-2 text-xl font-bold"><Gamepad2 className="h-5 w-5 text-fuchsia-500" />Draw and Guess</h1>
        <p className="mb-4 text-sm text-muted-foreground">Type your name to join the game.</p>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Your name" aria-label="Your name"
          className="w-full rounded-lg border bg-background px-3 py-2 text-center outline-none focus:ring-2 focus:ring-violet-500" />
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy || name.trim().length < 2}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-3 font-bold text-white shadow-lg disabled:opacity-50">
          <PaintBrush className="h-4 w-4" />{busy ? "Joining..." : "Join the game"}
        </button>
      </form>
    </main>
  );
}

/** The game for a guest. Switched off (or a new link made): it closes at once. */
export function GuestGame({ token, workspace, guest }: { token: string; workspace: string; guest: { id: string; name: string } }) {
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (off) return;
    const end = () => { stopSounds(); setOff(true); };
    // The developer's switch reaches everyone on this channel straight away.
    const supabase = createClient();
    const ch = supabase.channel(`dg-online:${workspace}`).on("broadcast", { event: "off" }, end).on("broadcast", { event: "guests_out" }, end).subscribe();
    // In case that message was missed.
    const check = () => fetch(`/api/game/guest?token=${encodeURIComponent(token)}`, { cache: "no-store" }).then((r) => { if (r.status === 404) end(); }, () => {});
    const t = setInterval(check, 10_000);
    const vis = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); supabase.removeChannel(ch); };
  }, [off, token, workspace]);
  if (off) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6 text-center">
        <div><h1 className="text-lg font-semibold">The game has ended</h1><p className="text-sm text-muted-foreground">Thanks for playing.</p></div>
      </main>
    );
  }
  return <GameGuard><DrawGuess guest={{ ...guest, workspace }} /></GameGuard>;
}
