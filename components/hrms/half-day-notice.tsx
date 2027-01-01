"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faClockRotateLeft } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

type Day = { date: string; work_minutes: number | null; request: { status: string; note: string | null } | null };

const SEEN_KEY = "hrms-half-day-seen";
const seen = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"); } catch { return []; } };
const remember = (date: string) => localStorage.setItem(SEEN_KEY, JSON.stringify([...seen().filter((d) => d !== date), date].slice(-30)));
const dayText = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const hoursText = (m: number | null) => (m == null ? null : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);

/**
 * A big notice when someone was marked half day. They may send a short reason to the CEO as a message;
 * the CEO can excuse the day (it becomes a full day). Sending is their choice; "Not now" closes it for that day.
 */
export function HalfDayNotice() {
  const [day, setDay] = useState<Day | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/hrms/attendance/half-days").then((r) => (r.ok ? r.json() : { days: [] })).then((j) => {
      const open = ((j.days ?? []) as Day[]).find((d) => !d.request && !seen().includes(d.date));
      if (open) setDay(open);
    }).catch(() => {});
  }, []);

  if (!day) return null;
  const close = () => { remember(day.date); setDay(null); setReason(""); };

  async function send() {
    if (!day) return;
    if (reason.trim().length < 3) { toast.error("Write a short reason"); return; }
    setBusy(true);
    // Sent as a message to the CEO (like the "Late or half days" box), not a correction, so it doesn't use up the one correction per cycle.
    const res = await fetch("/api/hrms/attendance/reason", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: day.date, reason: reason.trim() }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(j.error ?? "Could not send"); return; }
    toast.success("Reason sent.");
    close();
  }

  const worked = hoursText(day.work_minutes);
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
            <FontAwesomeIcon icon={faClockRotateLeft} className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center text-xl">You were marked half day</DialogTitle>
          <DialogDescription className="text-center">
            {dayText(day.date)}{worked ? `: ${worked} worked` : ""}. If there was a reason, you can send it. The day may be excused and counted in full. This doesn't use your correction.
          </DialogDescription>
        </DialogHeader>
        <Textarea rows={3} maxLength={300} placeholder="Why was it a half day? (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-center text-xs text-muted-foreground">Closed it by mistake? You can still send it today from the Attendance page.</p>
        <DialogFooter className="flex-row justify-between gap-2 sm:justify-between">
          <Button variant="outline" onClick={close} disabled={busy}>Not now</Button>
          <Button onClick={send} disabled={busy || reason.trim().length < 3}>Send</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
