"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { MessageSquare } from "@/components/shared/fa-icons";

type Day = { id: string; date: string; status: string; check_in: string | null; staff_reason: string | null; excused_at: string | null };
const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const fmtTime = (t: string | null) => (t ? new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");

/** Staff: late or half days in the last 30 days, with a box to give the reason. */
export function LateReasons({ employeeId }: { employeeId: string }) {
  const [days, setDays] = useState<Day[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 30 * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const { data } = await createClient().from("hr_attendance")
      .select("id, date, status, check_in, staff_reason, excused_at")
      .eq("employee_id", employeeId).gte("date", since).in("status", ["late", "half_day"])
      .order("date", { ascending: false });
    setDays((data ?? []) as Day[]);
  }, [employeeId]);
  useEffect(() => { load(); }, [load]);

  async function send(d: Day) {
    setBusy(true);
    try {
      const res = await fetch("/api/hrms/attendance/reason", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: d.date, reason: text }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Could not send");
      toast.success("Reason sent");
      setOpen(null); setText(""); load();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }

  if (!days.length) return null;
  return (
    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><MessageSquare className="h-4 w-4" />Late or half days</p>
      <p className="mt-0.5 text-xs text-amber-800">Give the reason on the same day (it can't be sent for a day that has passed). If the time itself is wrong, ask for a correction below (one per cycle, 26th to 25th).</p>
      <div className="mt-3 space-y-2">
        {days.map((d) => (
          <div key={d.id} className="rounded-lg bg-white p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><b>{fmtDay(d.date)}</b> · {d.status === "late" ? "Late" : "Half day"}{d.check_in ? `, in at ${fmtTime(d.check_in)}` : ""}</span>
              {open !== d.id && d.date === istToday() && (
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setOpen(d.id); setText(d.staff_reason ?? ""); }}>
                  {d.staff_reason ? "Change reason" : "Tell the reason"}
                </Button>
              )}
            </div>
            {d.staff_reason && open !== d.id && <p className="mt-1 text-xs text-gray-600">You said: &ldquo;{d.staff_reason}&rdquo;</p>}
            {!d.staff_reason && d.date !== istToday() && <p className="mt-1 text-xs text-gray-400">No reason was given.</p>}
            {open === d.id && (
              <div className="mt-2 space-y-2">
                <Textarea rows={2} maxLength={500} autoFocus placeholder="For example: bus was late, doctor's appointment…" value={text} onChange={(e) => setText(e.target.value)} />
                <div className="flex gap-2">
                  <Button size="sm" className="h-7 text-xs" disabled={busy || text.trim().length < 3} onClick={() => send(d)}>Send</Button>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpen(null)}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
