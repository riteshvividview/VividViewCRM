"use client";

import { useHrmsLive } from "@/components/hrms/hrms-live";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReasonInput, joinReason } from "@/components/hrms/half-day-notice";
import { Clock, MessageSquare, Trash2 } from "@/components/shared/fa-icons";

type Item = { id: string; date: string; kind: "reason" | "no_out"; status: string; check_in: string | null; check_out: string | null };
const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (t: string | null) => (t ? new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
/** Fired by the correction dialog on the attendance page. */
const CORRECTIONS_CHANGED = "vivi-corrections-changed";

const BADGE: Record<string, { label: string; cls: string }> = {
  half_day: { label: "Half day", cls: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" },
  absent: { label: "Absent", cls: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  late: { label: "Late", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
  no_out: { label: "No clock-out", cls: "bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300" },
};

/**
 * Staff: a waiting list of days in this pay cycle that still need something from them.
 * Half day / absent after coming in / late: send a reason (once; it goes to Ritesh and can't be changed).
 * Forgot to clock out: a reason too (no time entered; Ritesh checks and fixes it). Either can be removed ("my fault"): the day stays as it is.
 * Shown only while something is waiting.
 */
export function LateReasons() {
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<Item | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/hrms/attendance/to-explain", { cache: "no-store" }).catch(() => null);
    const j = res?.ok ? await res.json() : { items: [] };
    setItems(j.items ?? []);
  }, []);
  useHrmsLive(load);
  useEffect(() => {
    load();
    window.addEventListener(CORRECTIONS_CHANGED, load);
    window.addEventListener("hrms:punch", load);
    return () => { window.removeEventListener(CORRECTIONS_CHANGED, load); window.removeEventListener("hrms:punch", load); };
  }, [load]);

  async function post(d: Item, body: Record<string, unknown>, ok: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/hrms/attendance/reason", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: d.date, ...body }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Could not send");
      toast.success(ok);
      setOpen(null); setText(""); setPick(null); setRemove(null); load();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }

  if (!items.length) return null;

  return (
    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-500/20 dark:bg-amber-500/[0.06]">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
        <Clock className="h-4 w-4" />Needs your reason
        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">{items.length}</span>
      </p>
      <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-300/80">Had a shoot or permission? Tell Ritesh why; he can mark the day present. If it was your fault, remove it. You can do this any time this pay cycle.</p>
      <div className="mt-3 space-y-2">
        {items.map((d) => {
          const b = BADGE[d.kind === "no_out" ? "no_out" : d.status] ?? BADGE.half_day;
          const times = d.kind === "no_out" ? `In at ${fmtTime(d.check_in)}, no clock-out` : `${fmtTime(d.check_in)} – ${fmtTime(d.check_out)}`;
          return (
            <div key={d.id} className="rounded-lg border border-gray-100 bg-white p-3 text-sm dark:border-white/10 dark:bg-white/[0.03]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <b className="text-gray-900 dark:text-gray-100">{fmtDay(d.date)}</b>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${b.cls}`}>{b.label}</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">{times}</span>
                </div>
                {open !== d.id && (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" className="h-7 gap-1.5 text-xs" onClick={() => { setOpen(d.id); setPick(null); setText(""); }}><MessageSquare className="h-3 w-3" />Give reason</Button>
                    <Button size="icon" variant="ghost" aria-label="Remove, my fault" title="Remove (my fault)" className="h-7 w-7 text-gray-400 hover:text-red-600 dark:hover:text-red-400" onClick={() => setRemove(d)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>
              {open === d.id && (
                <div className="mt-2 space-y-2">
                  {d.kind === "no_out"
                    ? <textarea autoFocus rows={2} value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} placeholder="For example: forgot to punch out, left around 7 pm"
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
                    : <ReasonInput pick={pick} setPick={setPick} text={text} setText={setText} rows={2} autoFocus />}
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">Once sent, it goes to Ritesh and can&apos;t be changed.</p>
                  <div className="flex justify-between gap-2">
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpen(null)}>Not now</Button>
                    <Button size="sm" className="h-7 text-xs" disabled={busy || joinReason(pick, text).length < 3} onClick={() => post(d, { reason: joinReason(pick, text) }, "Reason sent to Ritesh")}>Send</Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={!!remove} onOpenChange={(v) => { if (!v) setRemove(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {remove ? fmtDay(remove.date) : ""}?</DialogTitle>
            <DialogDescription>
              {remove?.kind === "no_out"
                ? "The day stays without a clock-out and may count as a pay cut. Ritesh will see you accepted it."
                : `The day stays as ${remove?.status === "absent" ? "absent" : remove?.status === "late" ? "late" : "a half day"} and counts as a pay cut. Ritesh will see you accepted it. This can't be undone.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setRemove(null)} disabled={busy}>Keep it</Button>
            <Button variant="destructive" disabled={busy} onClick={() => remove && post(remove, { accept: true }, "Removed")}>Remove, my fault</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
