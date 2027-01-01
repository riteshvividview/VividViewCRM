"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const hm = (mins: number) => `${Math.floor(mins / 60)}h ${String(Math.max(0, Math.floor(mins % 60))).padStart(2, "0")}m`;
const time = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

/**
 * Asked before clocking out early. The reason is optional and is saved on that day's
 * attendance so HR can see it.
 */
export function EarlyClockOut({ open, onOpenChange, outBy, minutesLeft, halfMinutes = 270, fullMinutes = 540, busy, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  outBy: Date;
  minutesLeft: number;
  /** Time in the office needed for half a day, and for a full day. */
  halfMinutes?: number;
  fullMinutes?: number;
  busy?: boolean;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const inside = fullMinutes - minutesLeft;
  // Under the half-day time (4h 30m) the day counts as absent. Say until when to stay for a half day.
  const absent = inside < halfMinutes;
  const halfAt = new Date(outBy.getTime() - (fullMinutes - halfMinutes) * 60000);
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setReason(""); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{absent ? "If you clock out now, you'll be marked absent" : `Your ${fullMinutes / 60}-hour shift is not complete yet`}</DialogTitle>
          <DialogDescription>
            {absent
              ? <>You have been in for {hm(inside)}. Stay till <b>{time(halfAt)}</b> to be marked half day. If you had a shoot or permission, you can clock out now and give the reason; Ritesh can mark the day present.</>
              : <>You still have {hm(minutesLeft)} to go (until {time(outBy)}). Clocking out now makes today a half day. Are you sure you want to clock out?</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="early-reason" className="text-sm font-medium">Reason for leaving early <span className="font-normal text-muted-foreground">(optional)</span></label>
          <Textarea id="early-reason" value={reason} onChange={(e) => setReason(e.target.value.slice(0, 500))} rows={3}
            placeholder="For example: doctor's appointment, family emergency, client visit" />
          <p className="text-xs text-muted-foreground">Ritesh can see this reason.</p>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Stay clocked in</Button>
          <Button variant="destructive" onClick={() => onConfirm(reason.trim())} disabled={busy}>Clock out anyway</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
