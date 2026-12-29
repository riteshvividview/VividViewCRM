"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { MapPin } from "@/components/shared/fa-icons";

/**
 * Location checks during working hours (CEO setting in HRMS settings).
 * Mounted once in the app shell, so checks keep running in every app (Tasks too), not only in HRMS.
 * A browser can only read the location while the page is open: when it can't, the server sees a gap.
 */

type Fix = { latitude: number; longitude: number; accuracy: number };
type LocError = "denied" | "unavailable" | "timeout";
interface State {
  /** The rules apply to this person (checks are on and they're not exempt). */
  applies: boolean;
  /** HRMS can't be opened without location. */
  requireToOpen: boolean;
  /** Clocked in from the app and not out yet: checks are running. */
  tracking: boolean;
  /** Result of the last attempt to read the location: null = not tried yet. */
  status: "ok" | LocError | null;
  retry: () => void;
  /** Re-read the server state (after clocking in or out). */
  refresh: () => void;
}

const Ctx = createContext<State>({ applies: false, requireToOpen: false, tracking: false, status: null, retry: () => {}, refresh: () => {} });
export const useLocationChecks = () => useContext(Ctx);

/** Coming back to the app sends a location once this long has passed since the last one. */
const RETURN_GAP_MS = 5 * 60_000;

function readLocation(): Promise<Fix | LocError> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { resolve("unavailable"); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => resolve(e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

export function LocationChecksProvider({ children }: { children: React.ReactNode }) {
  const [server, setServer] = useState<{ applies: boolean; requireToOpen: boolean; tracking: boolean; interval: number } | null>(null);
  const [status, setStatus] = useState<State["status"]>(null);
  const lastSent = useRef(0);
  const busy = useRef(false);

  const closed = useRef(false);
  const refresh = useCallback(() => {
    if (closed.current) return;
    fetch("/api/hrms/attendance/location").then(async (r) => {
      // HRMS not open to this person: stop asking until the next page load.
      if (r.status === 401 || r.status === 403) { closed.current = true; setServer(null); return; }
      if (!r.ok) { setServer(null); return; }
      const j = await r.json();
      setServer({ applies: !!j.applies, requireToOpen: !!j.rules?.require_to_open, tracking: !!j.tracking, interval: Number(j.rules?.interval_minutes) || 30 });
      if (j.last_at) lastSent.current = Math.max(lastSent.current, new Date(j.last_at).getTime());
    }).catch(() => {});
  }, []);

  // One location read; sends it to the server when a check is due.
  const wantSend = useRef(false);
  const check = useCallback(async (send: boolean) => {
    // A read is already running: send its result too if this call needed a check.
    if (busy.current) { if (send) wantSend.current = true; return; }
    busy.current = true;
    const fix = await readLocation();
    busy.current = false;
    setStatus(typeof fix === "string" ? fix : "ok");
    if (!send && !wantSend.current) return;
    wantSend.current = false;
    lastSent.current = Date.now();
    await fetch("/api/hrms/attendance/location", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(typeof fix === "string" ? { error: fix } : fix),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5 * 60_000);
    const onPunch = () => refresh();
    window.addEventListener("hrms:punch", onPunch);
    return () => { clearInterval(t); window.removeEventListener("hrms:punch", onPunch); };
  }, [refresh]);

  // Read the location once as soon as the rules apply, so the gate knows whether it is on.
  useEffect(() => { if (server?.applies && status === null) void check(false); }, [server?.applies, status, check]);

  // The checks: every minute see whether one is due; also when the page comes back to the screen.
  useEffect(() => {
    if (!server?.applies || !server.tracking) return;
    // Every 30 minutes while the app is open, and each time they open it or come back to it
    // (another tab, another app, phone unlocked) once 5 minutes have passed since the last one.
    const since = () => Date.now() - lastSent.current;
    const tick = () => { if (document.visibilityState === "visible" && since() >= server.interval * 60_000) void check(true); };
    const back = () => { if (document.visibilityState === "visible" && since() >= RETURN_GAP_MS) void check(true); };
    back();
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [server?.applies, server?.tracking, server?.interval, check]);

  // Watch the location live while the rules apply: the moment it is turned off or back on,
  // the status changes and, while clocked in, a check is sent right away (not only every 30 minutes).
  const lastStatus = useRef<State["status"]>(null);
  useEffect(() => {
    if (!server?.applies || typeof navigator === "undefined" || !navigator.geolocation?.watchPosition) return;
    const send = (body: object) => {
      lastSent.current = Date.now();
      void fetch("/api/hrms/attendance/location", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const was = lastStatus.current; lastStatus.current = "ok"; setStatus("ok");
        if (server.tracking && was && was !== "ok") send({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy });
      },
      (e) => {
        const err: LocError = e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable";
        const was = lastStatus.current; lastStatus.current = err; setStatus(err);
        if (server.tracking && was === "ok" && err !== "timeout") send({ error: err });
      },
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [server?.applies, server?.tracking]);
  useEffect(() => { if (status) lastStatus.current = status; }, [status]);

  // Follow permission changes made in the browser while the app is open.
  useEffect(() => {
    if (!server?.applies || !navigator.permissions?.query) return;
    let perm: PermissionStatus | null = null;
    const onChange = () => void check(!!server?.tracking);
    navigator.permissions.query({ name: "geolocation" as PermissionName }).then((p) => { perm = p; p.addEventListener("change", onChange); }).catch(() => {});
    return () => perm?.removeEventListener("change", onChange);
  }, [server?.applies, server?.tracking, check]);

  const value: State = {
    applies: !!server?.applies, requireToOpen: !!server?.requireToOpen, tracking: !!server?.tracking, status,
    retry: () => void check(!!server?.tracking && Date.now() - lastSent.current >= (server?.interval ?? 30) * 60_000),
    refresh,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const HELP: Record<LocError, string> = {
  denied: "Location is blocked for this site. Tap the icon to the left of the address bar, allow Location, then press Try again. On a phone, also check that Location is on in the phone's settings.",
  unavailable: "Your device couldn't find your location. Turn on Location (GPS) in your device settings, then press Try again.",
  timeout: "Finding your location took too long. Move near a window or turn on Wi-Fi, then press Try again.",
};

/** Full screen shown in HRMS while location is off and the CEO requires it. */
export function LocationGate({ children }: { children: React.ReactNode }) {
  const s = useLocationChecks();
  if (!s.applies || !s.requireToOpen || s.status === "ok") return <>{children}</>;
  if (s.status === null) return <p className="py-16 text-center text-sm text-muted-foreground">Checking your location…</p>;
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 text-center">
      <div className="max-w-md">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600"><MapPin className="h-6 w-6" /></span>
        <h1 className="mt-4 text-xl font-semibold">Turn on location to use HRMS</h1>
        <p className="mt-2 text-sm text-muted-foreground">{HELP[s.status]}</p>
        <p className="mt-2 text-xs text-muted-foreground">Your location is checked during working hours on days you clock in from the app.</p>
        <button onClick={s.retry} className="mt-5 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Try again</button>
      </div>
    </div>
  );
}

/** Thin warning in every other app while clocked in and the location can't be read. */
export function LocationBanner() {
  const s = useLocationChecks();
  if (!s.applies || !s.tracking || s.status === "ok" || s.status === null) return null;
  return (
    <div className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
      <MapPin className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1">Location is off. Your location checks are being missed and the CEO can see this. Turn location on.</span>
      <button onClick={s.retry} className="font-semibold underline">Try again</button>
    </div>
  );
}
