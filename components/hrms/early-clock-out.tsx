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
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setReason(""); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Your {fullMinutes / 60}-hour shift is not complete yet</DialogTitle>
          <DialogDescription>
            You still have {hm(minutesLeft)} to go (until {time(outBy)}). {fullMinutes - minutesLeft < halfMinutes ? `Less than ${hm(halfMinutes)} in the office counts as absent.` : "Clocking out now makes today a half day."}
            Are you sure you want to clock out?
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="early-reason" className="text-sm font-medium">Reason for leaving early <span className="font-normal text-muted-foreground">(optional)</span></label>
          <Textarea id="early-reason" value={reason} onChange={(e) => setReason(e.target.value.slice(0, 500))} rows={3}
            placeholder="For example: doctor's appointment, family emergency, client visit" />
          <p className="text-xs text-muted-foreground">HR can see this reason.</p>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Stay clocked in</Button>
          <Button variant="destructive" onClick={() => onConfirm(reason.trim())} disabled={busy}>Clock out anyway</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
