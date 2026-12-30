"use client";
// The CEO's actions on a leave request from a person's profile: approve, reject, change (pending) and cancel (approved).
import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Pencil, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";

export type ProfileLeave = {
  id: string;
  status: string;
  from_date: string;
  to_date: string;
  leave_type_id: string;
  is_half_day: boolean | null;
  half_day_session: string | null;
};

const PENDING = ["pending", "pending_l1", "pending_l2"];
const field = "mt-1 block w-full rounded-md border bg-background px-2 py-2 text-sm";

async function post(id: string, body: object) {
  const res = await fetch(`/api/hrms/leaves/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Action failed");
}

export function ProfileLeaveActions({ leave, onDone }: { leave: ProfileLeave; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState(false);
  const [types, setTypes] = useState<{ id: string; name: string }[]>([]);
  const [draft, setDraft] = useState({ leave_type_id: leave.leave_type_id, from_date: leave.from_date, to_date: leave.to_date, is_half_day: !!leave.is_half_day, half_day_session: leave.half_day_session ?? "first_half" });
  const pending = PENDING.includes(leave.status);

  async function run(body: object, done: string) {
    setBusy(true);
    try {
      await post(leave.id, body);
      toast.success(done);
      setRejecting(false);
      setEditing(false);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function openEdit() {
    setDraft({ leave_type_id: leave.leave_type_id, from_date: leave.from_date, to_date: leave.to_date, is_half_day: !!leave.is_half_day, half_day_session: leave.half_day_session ?? "first_half" });
    setEditing(true);
    if (!types.length) {
      const { data } = await createClient().from("hr_leave_types").select("id, name, is_active").order("name");
      setTypes((data ?? []).filter((t) => t.is_active !== false || t.id === leave.leave_type_id));
    }
  }

  if (!pending && leave.status !== "approved") return null;
  const btn = "h-7 px-2 text-xs";
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {pending && (
          <>
            <Button size="sm" variant="outline" className={btn} disabled={busy} onClick={openEdit}><Pencil className="mr-1 h-3 w-3" />Change</Button>
            <Button size="sm" variant="outline" className={btn + " border-red-200 text-red-600 hover:bg-red-50"} disabled={busy} onClick={() => { setReason(""); setRejecting(true); }}><XCircle className="mr-1 h-3 w-3" />Reject</Button>
            <Button size="sm" className={btn + " bg-green-600 text-white hover:bg-green-700"} disabled={busy} onClick={() => run({ action: "approve" }, "Leave approved")}><CheckCircle2 className="mr-1 h-3 w-3" />Approve</Button>
          </>
        )}
        {leave.status === "approved" && (
          <Button size="sm" variant="ghost" className={btn + " text-muted-foreground"} disabled={busy} onClick={() => { if (window.confirm("Cancel this leave?")) run({ action: "cancel" }, "Leave cancelled"); }}><Ban className="mr-1 h-3 w-3" />Cancel</Button>
        )}
      </div>

      <Dialog open={rejecting} onOpenChange={(o) => !o && !busy && setRejecting(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Reject leave request</DialogTitle></DialogHeader>
          <label className="text-sm">Reason<textarea className={field} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)} disabled={busy}>Back</Button>
            <Button variant="destructive" disabled={busy || !reason.trim()} onClick={() => run({ action: "reject", reason }, "Leave rejected")}>Reject</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editing} onOpenChange={(o) => !o && !busy && setEditing(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Change leave request</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block">Leave type
              <select className={field} value={draft.leave_type_id} onChange={(e) => setDraft({ ...draft, leave_type_id: e.target.value })}>
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4 shrink-0" checked={draft.is_half_day} onChange={(e) => setDraft({ ...draft, is_half_day: e.target.checked, to_date: e.target.checked ? draft.from_date : draft.to_date })} />
              Half day
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">{draft.is_half_day ? "Date" : "From"}
                <input type="date" className={field} value={draft.from_date} onChange={(e) => setDraft({ ...draft, from_date: e.target.value, to_date: draft.is_half_day || draft.to_date < e.target.value ? e.target.value : draft.to_date })} />
              </label>
              {draft.is_half_day ? (
                <label className="block">Half
                  <select className={field} value={draft.half_day_session} onChange={(e) => setDraft({ ...draft, half_day_session: e.target.value })}>
                    <option value="first_half">First half</option>
                    <option value="second_half">Second half</option>
                  </select>
                </label>
              ) : (
                <label className="block">To
                  <input type="date" className={field} min={draft.from_date} value={draft.to_date} onChange={(e) => setDraft({ ...draft, to_date: e.target.value })} />
                </label>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Days and balance are worked out again. They are told about the change. It stays pending until you approve it.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(false)} disabled={busy}>Back</Button>
            <Button disabled={busy || !draft.leave_type_id || !draft.from_date || !draft.to_date} onClick={() => run({ action: "edit", ...draft }, "Leave request changed")}>Save changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
