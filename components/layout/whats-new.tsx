"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBullhorn, faCirclePlay, faLocationDot } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogPortal } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

interface Announcement { id: string; title: string; body: string; place: string | null; video: boolean; created_at: string; seen: boolean }

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/**
 * The announcement popup, under the highlighted "New features" icon in the top bar. "Got it" is the only way out: no close button,
 * and Escape or a click outside does nothing.
 */
export function AnnouncementPopup({ title, body, place, videoUrl, onGotIt }: {
  title: string; body: string; place: string | null; videoUrl: string | null; onGotIt: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Where the icon is, so the popup hangs right below it with its arrow on it.
  const [at, setAt] = useState<{ x: number; y: number; w: number; h: number; view: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const b = document.querySelector("[data-whats-new]")?.getBoundingClientRect();
      if (b) setAt({ x: b.x, y: b.y, w: b.width, h: b.height, view: document.documentElement.clientWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const center = at ? at.x + at.w / 2 : 0;
  // Its right edge is a little past the icon, but never so far left that it leaves a phone screen.
  const right = at ? Math.max(12, Math.min(at.view - center - 48, at.view - 12 - Math.min(448, at.view - 24))) : 12;
  const top = at ? at.y + at.h + 16 : 72;
  // Escape must not reach a window that was open underneath (it would close and lose what was typed).
  useEffect(() => {
    const stop = (e: KeyboardEvent) => { if (e.key === "Escape") e.stopImmediatePropagation(); };
    window.addEventListener("keydown", stop, true);
    return () => window.removeEventListener("keydown", stop, true);
  }, []);
  return (
    <DialogPrimitive.Root open>
      <DialogPortal>
        {/* Keeps the page readable: no blur, only a light shade with the icon left bright. */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-[90] overflow-hidden">
          {at && (
            <span aria-hidden className="absolute rounded-lg ring-2 ring-primary shadow-[0_0_0_9999px_rgb(0_0_0/0.15)]" style={{ left: at.x - 3, top: at.y - 3, width: at.w + 6, height: at.h + 6 }}>
              <span className="absolute inset-0 animate-ping rounded-lg ring-2 ring-primary [animation-duration:1.8s] motion-reduce:animate-none" />
            </span>
          )}
        </DialogPrimitive.Overlay>
        <DialogPrimitive.Content
          ref={ref} tabIndex={-1} aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()} // page shortcuts (like T for a new task) wait too
          onInteractOutside={(e) => e.preventDefault()}
          // Focus the popup, not the button: someone typing when it opens must not dismiss it with Space or Enter.
          onOpenAutoFocus={(e) => { e.preventDefault(); ref.current?.focus(); }}
          style={{ top, right, maxHeight: `calc(100dvh - ${top + 12}px)` }}
          className="fixed z-[90] flex w-[calc(100%-1.5rem)] max-w-md flex-col rounded-2xl bg-background shadow-2xl outline-none ring-2 ring-primary data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2"
        >
          {at && <span aria-hidden className="absolute -top-2 h-4 w-4 rotate-45 rounded-tl border-l-2 border-t-2 border-primary bg-background" style={{ right: at.view - right - center - 8 }} />}
          <div className="relative min-h-0 flex-1 overflow-y-auto rounded-t-2xl bg-background">
            {videoUrl && <video key={videoUrl} src={videoUrl} controls playsInline preload="metadata" className="max-h-[50dvh] w-full bg-black" />}
            <div className="p-6 pb-4">
              <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                <FontAwesomeIcon icon={faBullhorn} className="h-3 w-3" />New feature
              </p>
              <DialogPrimitive.Title className="break-words text-xl font-semibold tracking-tight">{title}</DialogPrimitive.Title>
              {body && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{body}</p>}
              {place && (
                <p className="mt-4 flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
                  <FontAwesomeIcon icon={faLocationDot} className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="min-w-0 break-words"><span className="font-medium">Where to find it: </span>{place}</span>
                </p>
              )}
            </div>
          </div>
          <div className="border-t p-4"><Button className="w-full" onClick={onGotIt}>Got it</Button></div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}

/**
 * Top bar icon listing what's new, plus the popup that opens by itself for
 * everything the person hasn't confirmed yet. Updates live.
 */
export function WhatsNew() {
  const [list, setList] = useState<Announcement[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  const confirmed = useRef(new Set<string>());
  const latest = useRef(0);
  const playing = usePathname().startsWith("/dashboard/games"); // wait until they leave the game

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const r = await fetch("/api/announcements");
      if (!r.ok) return;
      const { announcements } = (await r.json()) as { announcements: Announcement[] };
      if (mine === latest.current) setList(announcements.map((a) => (confirmed.current.has(a.id) ? { ...a, seen: true } : a)));
    } catch {}
  }, []);
  useEffect(() => {
    load();
    window.addEventListener("vv:announce", load);
    return () => window.removeEventListener("vv:announce", load);
  }, [load]);

  const unseen = list.filter((a) => !a.seen);
  // Opened from the icon, else the oldest one not confirmed yet.
  const current = list.find((a) => a.id === viewing) ?? (playing ? undefined : unseen[unseen.length - 1]);

  async function gotIt(a: Announcement) {
    setViewing(null);
    if (a.seen) return;
    confirmed.current.add(a.id);
    setList((l) => l.map((x) => (x.id === a.id ? { ...x, seen: true } : x)));
    try {
      const r = await fetch("/api/announcements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: a.id }) });
      if (!r.ok) throw new Error();
    } catch {
      confirmed.current.delete(a.id);
      setList((l) => l.map((x) => (x.id === a.id ? { ...x, seen: false } : x)));
      toast.error("Could not save that. Check your connection and click Got it again.");
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="relative h-8 w-8" data-whats-new aria-label="New features" title="New features">
            <FontAwesomeIcon icon={faBullhorn} className="h-4 w-4" />
            {unseen.length > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unseen.length}</span>}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>New features</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {list.length === 0 && <p className="px-2 py-4 text-center text-sm text-muted-foreground">Nothing new right now.</p>}
          <div className="max-h-80 overflow-y-auto">
            {list.map((a) => (
              <DropdownMenuItem key={a.id} onSelect={() => setViewing(a.id)} className="gap-2.5">
                <FontAwesomeIcon icon={a.video ? faCirclePlay : faBullhorn} className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">{a.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{day(a.created_at)}</span>
              </DropdownMenuItem>
            ))}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {current && (
        <AnnouncementPopup key={current.id} title={current.title} body={current.body} place={current.place}
          videoUrl={current.video ? `/api/announcements/${current.id}/video` : null} onGotIt={() => gotIt(current)} />
      )}
    </>
  );
}
