"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ReasonInput, joinReason } from "@/components/hrms/half-day-notice";
import { createClient } from "@/lib/supabase/client";
import { MessageSquare } from "@/components/shared/fa-icons";

type Day = { id: string; date: string; status: string; check_in: string | null; staff_reason: string | null; excused_at: string | null };
const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (t: string | null) => (t ? new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");

/** Staff: late or half days in the last 30 days, with a box to tell Ritesh why. */
export function LateReasons({ employeeId }: { employeeId: string }) {
  const [days, setDays] = useState<Day[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 30 * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const { data } = await createClient().from("hr_attendance")
      .select("id, date, status, check_in, staff_reason, excused_at")
      .eq("employee_id", employeeId).gte("date", since).in("status", ["late", "half_day", "absent"])
      .order("date", { ascending: false });
    // Absent only when they did come in (left before the half-day time).
    setDays(((data ?? []) as Day[]).filter((d) => d.status !== "absent" || d.check_in));
  }, [employeeId]);
  useEffect(() => { load(); }, [load]);

  async function send(d: Day) {
    setBusy(true);
    try {
      const res = await fetch("/api/hrms/attendance/reason", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: d.date, reason: joinReason(pick, text) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Could not send");
      toast.success("Reason sent to Ritesh");
      setOpen(null); setText(""); setPick(null); load();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }

  if (!days.length) return null;
  return (
    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><MessageSquare className="h-4 w-4" />Late or half days</p>
      <p className="mt-0.5 text-xs text-amber-800">Had a shoot or permission? Tell Ritesh why; he can mark the day present. You can send it any time until that month's payroll is closed. If the time itself is wrong, ask for a correction instead (one per cycle, 26th to 25th).</p>
      <div className="mt-3 space-y-2">
        {days.map((d) => (
          <div key={d.id} className="rounded-lg bg-white p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><b>{fmtDay(d.date)}</b> · {d.status === "late" ? "Late" : d.status === "absent" ? "Absent (left early)" : "Half day"}{d.check_in ? `, in at ${fmtTime(d.check_in)}` : ""}</span>
              {open !== d.id && !d.excused_at && (
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setOpen(d.id); setPick(null); setText(d.staff_reason ?? ""); }}>
                  {d.staff_reason ? "Change reason" : "Tell the reason"}
                </Button>
              )}
            </div>
            {d.staff_reason && open !== d.id && <p className="mt-1 text-xs text-gray-600">You said: &ldquo;{d.staff_reason}&rdquo;</p>}
            {d.excused_at && <p className="mt-1 text-xs font-medium text-emerald-600">Present · Excused</p>}
            {open === d.id && (
              <div className="mt-2 space-y-2">
                <ReasonInput pick={pick} setPick={setPick} text={text} setText={setText} rows={2} autoFocus />
                <div className="flex gap-2">
                  <Button size="sm" className="h-7 text-xs" disabled={busy || joinReason(pick, text).length < 3} onClick={() => send(d)}>Send</Button>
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
