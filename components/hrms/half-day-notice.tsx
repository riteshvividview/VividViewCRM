"use client";

import { useCallback, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faClockRotateLeft } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Day = { date: string; status: string; check_out: string | null; leave_at: string | null; work_minutes: number | null; request: { status: string; note: string | null } | null };

/** Quick picks for why someone came in late or left early. */
export const REASON_OPTIONS = ["Shoot", "Permission", "Client meeting", "Medical", "Other"] as const;

/** "Shoot: at Jubilee Hills", or just "Shoot", or just the typed text. */
export const joinReason = (pick: string | null, text: string) => {
  const t = text.trim();
  if (pick && pick !== "Other") return t ? `${pick}: ${t}` : pick;
  return t;
};

/** The quick picks plus a text box. Used by the pop-up and the "Late or half days" box. */
export function ReasonInput({ pick, setPick, text, setText, rows = 3, autoFocus }: {
  pick: string | null; setPick: (v: string | null) => void; text: string; setText: (v: string) => void; rows?: number; autoFocus?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {REASON_OPTIONS.map((o) => (
          <button key={o} type="button" onClick={() => setPick(pick === o ? null : o)}
            className={cn("h-8 min-h-0 rounded-full border px-3 text-xs font-medium transition",
              pick === o ? "border-indigo-500 bg-indigo-600 text-white" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50")}>
            {o}
          </button>
        ))}
      </div>
      <Textarea rows={rows} maxLength={450} autoFocus={autoFocus} placeholder={pick && pick !== "Other" ? `Add details (optional), e.g. where the ${pick.toLowerCase()} was` : "Write the reason"}
        value={text} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}

const SEEN_KEY = "hrms-half-day-seen";
const seen = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"); } catch { return []; } };
const remember = (key: string) => localStorage.setItem(SEEN_KEY, JSON.stringify([...seen().filter((d) => d !== key), key].slice(-30)));
const dayText = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const hoursText = (m: number | null) => (m == null ? null : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const t12 = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * A big notice when today is marked half day (came in after the grace time) or absent (came in, but left before the
 * half-day time). They can pick a reason (Shoot, Permission…) and add text, or skip. Ritesh sees it and can excuse the day.
 * If it is closed, the reason can still be given from the Attendance page.
 */
export function HalfDayNotice() {
  const [day, setDay] = useState<Day | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    fetch("/api/hrms/attendance/half-days").then((r) => (r.ok ? r.json() : { days: [] })).then((j) => {
      // Absent only shows once they have clocked out.
      const open = ((j.days ?? []) as Day[]).find((d) => !d.request && (d.status !== "absent" || d.check_out) && !seen().includes(`${d.date}:${d.status}`));
      setDay((cur) => cur ?? open ?? null);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    check();
    const t = setInterval(check, 60000);
    const soon = () => setTimeout(check, 1500);
    window.addEventListener("hrms:punch", soon);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(t); window.removeEventListener("hrms:punch", soon); document.removeEventListener("visibilitychange", check); };
  }, [check]);

  if (!day) return null;
  const close = () => { remember(`${day.date}:${day.status}`); setDay(null); setPick(null); setText(""); };
  const reason = joinReason(pick, text);

  async function send() {
    if (!day) return;
    if (reason.length < 3) { toast.error("Pick a reason or write one"); return; }
    setBusy(true);
    // Sent as a message (like the "Late or half days" box), not a correction, so it doesn't use up the one correction per cycle.
    const res = await fetch("/api/hrms/attendance/reason", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: day.date, reason }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(j.error ?? "Could not send"); return; }
    toast.success("Reason sent to Ritesh.");
    close();
  }

  const absent = day.status === "absent";
  const worked = hoursText(day.work_minutes);
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
            <FontAwesomeIcon icon={faClockRotateLeft} className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center text-xl">{absent ? "You were marked absent" : "Your day is marked as half day"}</DialogTitle>
          <DialogDescription className="text-center">
            {dayText(day.date)}.{" "}
            {absent
              ? <>You left before the half-day time{worked ? ` (${worked} in)` : ""}.</>
              : <>You came in after the grace time.{day.leave_at ? <> You can leave at <b>{t12(day.leave_at)}</b>.</> : null}</>}
            {" "}Had a shoot or permission? Tell Ritesh why; he can mark the day present. This doesn&apos;t use your correction.
          </DialogDescription>
        </DialogHeader>
        <ReasonInput pick={pick} setPick={setPick} text={text} setText={setText} />
        <p className="text-center text-xs text-muted-foreground">Closed it by mistake? You can still send it from the Attendance page.</p>
        <DialogFooter className="flex-row justify-between gap-2 sm:justify-between">
          <Button variant="outline" onClick={close} disabled={busy}>Not now</Button>
          <Button onClick={send} disabled={busy || reason.length < 3}>Send</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
