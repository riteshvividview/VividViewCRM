"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useFeature, useIsDeveloper, useShellProfile } from "@/lib/supabase/profile-context";
import { isInterested, joinOnline, setComing, leaveOnline, onlineStore, onPing, switchOffNow, type Ping } from "@/lib/game/online";
import { loadNotifyPrefs, notifyPrefsStore } from "@/lib/game/notify-prefs";
import { chimeThrice, launchFanfare, setMuted, sfx } from "@/lib/game/sound";
import { hideCount, hideGame, isGameHidden, showGame, useGameHidden, useGameOn } from "@/lib/game/off";
import { toast } from "sonner";
import { celebrateAt } from "@/lib/game/sakuga";
import { Clock, Gamepad2, X } from "@/components/shared/fa-icons";
import { cn } from "@/lib/utils";

export const GAME_PATH = "/dashboard/games/draw-guess";
type Msg =
  | { kind: "launch" }
  | { kind: "starting"; by: string; players: string[] }
  | { kind: "interested"; name: string }
  | { kind: "joined"; name: string }
  | { kind: "wave"; name: string };

/** Invitations stay on screen, glowing, until the person answers. */
const ASKS = new Set<Msg["kind"]>(["launch", "starting", "wave"]);

const SAME_PERSON_GAP = 2 * 60 * 1000; // at most one "interested"/"joined" popup per person every 2 minutes

/**
 * Runs only for people the game is switched on for (excluded people never connect, so they see nothing).
 * Shows the big top popup with the chimes, unless the person turned game notifications off.
 */
export function GameAnnouncer() {
  const allowed = useFeature("draw_guess");
  const hidden = useGameHidden();
  const on = useGameOn();
  const isDev = useIsDeveloper();
  const soundsOff = useFeature("game_sounds_off");
  useEffect(() => { setMuted(soundsOff); }, [soundsOff]);
  const profile = useShellProfile();
  const router = useRouter();
  const pathname = usePathname();
  const online = useSyncExternalStore(onlineStore.subscribe, onlineStore.get, onlineStore.server);
  const prefs = useSyncExternalStore(notifyPrefsStore.subscribe, notifyPrefsStore.get, notifyPrefsStore.server);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [shown, setShown] = useState(false);
  // An open invitation is never pushed aside by smaller news (someone joined, someone is interested).
  const msgRef = useRef(msg); msgRef.current = msg;
  const offer = (m: Msg) => { const cur = msgRef.current; if (cur && ASKS.has(cur.kind) && !ASKS.has(m.kind)) return; setMsg(m); };
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFrom = useRef(new Map<string, number>());
  const mutedRef = useRef(prefs.off); mutedRef.current = prefs.off;
  const pathRef = useRef(pathname); pathRef.current = pathname;

  useEffect(() => {
    if (!on || !profile?.workspace_id) { leaveOnline(); return; }
    joinOnline(profile.workspace_id, { id: profile.user_id, name: profile.full_name || "Someone", pic: profile.avatar_url ?? null });
    void loadNotifyPrefs();
  }, [on, profile?.workspace_id, profile?.user_id, profile?.full_name, profile?.avatar_url]);
  useEffect(() => () => leaveOnline(), []);

  const allowedRef = useRef(allowed); allowedRef.current = allowed;
  // Switched off: out of the game page at once, then re-read what this person may see.
  useEffect(() => {
    if (!hidden) return;
    if (!allowed) { showGame(); return; } // the server agrees it's off, so nothing is left to hide
    setMsg(null); setShown(false);
    if (pathname.startsWith(GAME_PATH)) router.replace("/dashboard");
    else router.refresh();
  }, [hidden, allowed, pathname, router]);

  // A switch changed in the developer console: show or hide things straight away.
  useEffect(() => {
    /** Asks the server whether the game is still on for me. Only news from the server itself may bring it back. */
    const check = async (mayShow: boolean) => {
      const n = hideCount();
      const r = await fetch("/api/game/prefs", { cache: "no-store" }).catch(() => null);
      if (r?.status === 404) { if (!isGameHidden()) hideGame(); }
      else if (r?.ok && mayShow && n === hideCount()) showGame();
    };
    const onRefresh = async () => {
      if (allowedRef.current || isGameHidden()) await check(true);
      if (!pathRef.current.startsWith(GAME_PATH) || !isGameHidden()) router.refresh();
    };
    // In case the live message was missed (connection down, laptop asleep).
    const again = () => {
      const p = pathRef.current;
      if (document.visibilityState === "visible" && allowedRef.current && !isGameHidden() && (p === "/dashboard" || p.startsWith(GAME_PATH))) void check(false);
    };
    const t = setInterval(() => { if (pathRef.current.startsWith(GAME_PATH)) again(); }, 10_000);
    window.addEventListener("vv:refresh", onRefresh);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(t); window.removeEventListener("vv:refresh", onRefresh); window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [router]);

  // Ctrl + ` (the key under Esc): the developer switches the game off for everyone, from any page.
  useEffect(() => {
    if (!isDev || !allowed) return;
    const save = () => fetch("/api/dev", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "feature", key: "draw_guess", enabled: false }) }).then((r) => r.ok, () => false);
    const onKey = async (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.code !== "Backquote") return;
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      switchOffNow();
      if (!(await save()) && !(await save())) toast.error("That wasn't saved. Press it again.");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isDev, allowed]);

  // Server pings (launch, a game starting, the developer changing my settings).
  useEffect(() => {
    const onGame = (e: Event) => {
      const m = (e as CustomEvent<Msg | { kind: "prefs" } | { kind: "sound"; on: boolean }>).detail;
      if (!m?.kind) return;
      if ((m.kind as string) === "off") { hideGame(); return; }
      if (m.kind === "prefs") { void loadNotifyPrefs(); return; }
      if (m.kind === "sound") { setMuted(!(m as unknown as { on: boolean }).on); return; }
      if (m.kind === "launch") { showGame(); router.refresh(); } // picks up the switch so the app tile appears
      if (mutedRef.current) return;
      if (m.kind === "starting" && pathRef.current.startsWith(GAME_PATH)) return; // already there
      offer(m as Msg);
    };
    window.addEventListener("vv:game", onGame);
    return () => window.removeEventListener("vv:game", onGame);
  }, [router]);

  // Pings from other players: someone is interested, someone joined, someone waved at me.
  useEffect(() => {
    if (!on) return;
    return onPing((p: Ping) => {
      if (mutedRef.current) return;
      const here = pathRef.current.startsWith(GAME_PATH);
      if (p.type === "wave") {
        if (p.to !== profile?.user_id || here) return;
        offer({ kind: "wave", name: p.name });
        return;
      }
      // Only people who are up for a game (or already in it) hear about interest and joins.
      const last = lastFrom.current.get(`${p.type}:${p.from}`) ?? 0;
      if (Date.now() - last < SAME_PERSON_GAP) return;
      if (p.type === "interested" && (here || isInterested())) { lastFrom.current.set(`${p.type}:${p.from}`, Date.now()); offer({ kind: "interested", name: p.name }); }
      if (p.type === "joined" && !here && isInterested()) { lastFrom.current.set(`${p.type}:${p.from}`, Date.now()); offer({ kind: "joined", name: p.name }); }
    });
  }, [on, profile?.user_id]);

  useEffect(() => {
    if (!msg) return;
    const r = requestAnimationFrame(() => {
      setShown(true);
      if (msg.kind === "launch") launchFanfare();
      else if (msg.kind === "starting" || msg.kind === "wave") chimeThrice();
      else sfx.turn();
      setTimeout(() => celebrateAt(cardRef.current, msg.kind === "launch" ? "don" : msg.kind === "wave" ? "pon" : "gogo"), 350);
    });
    if (!ASKS.has(msg.kind)) timer.current = setTimeout(close, 15000);
    return () => { cancelAnimationFrame(r); if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msg]);

  // Opening the game closes it, unless it's news for someone already playing.
  useEffect(() => { if (pathname.startsWith(GAME_PATH) && msg?.kind !== "interested") close(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [pathname]);

  /** The answer to an invitation: join now, join in a few minutes (the room sees it and can wave once it's time), or not now. */
  function answer(minutes: number | "now" | null) {
    if (minutes === "now") { setComing(null); close(); router.push(GAME_PATH); return; }
    setComing(minutes);
    close();
    if (minutes) toast.success(`Got it. The players will know you're joining in ${minutes} minutes.`, { duration: 2500 });
  }

  function close() {
    setShown(false);
    setTimeout(() => setMsg(null), 300);
  }

  if (!msg || !on) return null;
  const others = online.filter((p) => p.id !== profile?.user_id);
  const playing = online.filter((p) => p.inGame);
  const keen = online.filter((p) => p.interested);
  const names = msg.kind === "starting" ? msg.players : others.map((p) => p.name);
  const inGameNow = pathname.startsWith(GAME_PATH);
  const ask = ASKS.has(msg.kind) && !inGameNow;

  const copy = {
    launch: { title: "Draw and Guess is on!", body: "A quick game to refresh your mind. Join in if you're interested." },
    starting: { title: msg.kind === "starting" ? `${msg.by} is starting a game!` : "", body: "Grab a pencil and jump in before the first round starts." },
    interested: { title: msg.kind === "interested" ? `${msg.name} is up for a game!` : "", body: inGameNow ? "Wave at them from the players list, or start a round." : "Join the game and play together." },
    joined: { title: msg.kind === "joined" ? `${msg.name} joined the game` : "", body: "They're in the room now. Come and play!" },
    wave: { title: msg.kind === "wave" ? `${msg.name} waved at you!` : "", body: "They're in the game and waiting for you. Come and play!" },
  }[msg.kind];

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4 pt-4">
      {ask && <style>{`@keyframes dgAsk{0%,100%{box-shadow:0 0 0 0 rgba(217,70,239,.65),0 25px 50px -12px rgba(0,0,0,.4)}50%{box-shadow:0 0 0 10px rgba(217,70,239,0),0 25px 50px -12px rgba(0,0,0,.4)}}`}</style>}
      <div
        ref={cardRef}
        role="dialog"
        aria-label="Draw and Guess"
        className={cn(
          "pointer-events-auto relative w-full max-w-2xl overflow-hidden rounded-2xl border border-violet-300/50 bg-gradient-to-br from-violet-700 via-purple-700 to-fuchsia-700 text-white shadow-2xl transition-all duration-300 ease-out",
          shown ? "translate-y-0 opacity-100" : "-translate-y-8 opacity-0",
          ask && shown && "animate-[dgAsk_1.6s_ease-in-out_infinite]",
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/games/draw-guess/launch-hero.webp" alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        {!ask && (
          <button type="button" onClick={close} aria-label="Close" className="absolute right-3 top-3 z-10 rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        )}
        <div className="relative px-5 py-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/70">Keep it secret</p>
          <h2 className="text-xl font-bold">{copy.title}</h2>
          <p className="text-sm text-white/85">{copy.body}</p>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 font-semibold">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300" />
              {online.length} online{playing.length ? ` · ${playing.length} playing` : ""}{keen.length ? ` · ${keen.length} interested` : ""}
            </span>
            {names.slice(0, 6).map((n) => (
              <span key={n} className="rounded-full bg-white/10 px-2 py-0.5">{n}</span>
            ))}
            {names.length > 6 && <span className="text-xs text-white/75">+{names.length - 6} more</span>}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {ask ? (
              <>
                <button type="button" onClick={() => answer("now")}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-1.5 text-sm font-bold text-violet-700 shadow-lg transition-transform hover:scale-105 active:scale-95">
                  <Gamepad2 className="h-4 w-4" />I&apos;m in
                </button>
                {[5, 10].map((m) => (
                  <button key={m} type="button" onClick={() => answer(m)} className="inline-flex items-center gap-2 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold hover:bg-white/25">
                    <Clock className="h-4 w-4" />In {m} minutes
                  </button>
                ))}
                <button type="button" onClick={() => answer(null)} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white">Not now</button>
              </>
            ) : (
              <>
                {!inGameNow && (
                  <button type="button" onClick={() => { close(); router.push(GAME_PATH); }}
                    className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-1.5 text-sm font-bold text-violet-700 shadow-lg transition-transform hover:scale-105 active:scale-95">
                    <Gamepad2 className="h-4 w-4" />Join the game
                  </button>
                )}
                <button type="button" onClick={close} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">{inGameNow ? "OK" : "Maybe later"}</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
