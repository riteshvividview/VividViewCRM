"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { Dialog, DialogContent, DialogTitle, DialogHeader } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { profileLink } from "./employee-scope";
type Day = {
  name: string;
  status: string;
  mode: string;
  start: string;
  end: string;
  overnight: boolean;
  leaves: string[];
  full: boolean;
  revision: string;
};
export function AttendanceFix({
  employee,
  date,
  refresh,
  label = "Correct",
}: {
  employee: string;
  date: string;
  refresh: () => void;
  label?: string;
}) {
  const role = useShellProfile()?.role;
  const [day, setDay] = useState<Day | null>(null),
    [draft, setDraft] = useState<Day | null>(null);
  const [override, setOverride] = useState<{ token: string; message: string } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  // Off: a plain edit (our own mistake), no reason needed. On: a correction with a reason.
  const [asCorrection, setAsCorrection] = useState(false);
  const [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (role !== "super_admin") return null;
  async function submit(save: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/hrms/attendance/admin-correction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(save ? draft : {}),
          action: save ? "correct" : "review",
          employee_id: employee,
          date,
          reason,
          as_correction: asCorrection,
          confirmOverride: confirmed ? override?.token : undefined,
        }),
      });
      const json = await response.json();
      if (json.confirmation) {
        setOverride({ token: json.confirmation, message: json.error });
        setConfirmed(false);
        return;
      }
      if (!response.ok) throw new Error(json.error || "Unable to correct attendance");
      if (save) {
        setDay(null);
        setDraft(null);
        if (json.warning) toast.warning(json.warning);
        else toast.success(asCorrection ? "Attendance corrected" : "Attendance updated");
        refresh();
      } else {
        setOverride(null);
        setConfirmed(false);
        setDay(json);
        setReason("");
        setAsCorrection(false);
        setDraft({
          ...json,
          status: json.full
            ? "on_leave"
            : json.status === "work_from_home"
              ? "present"
              : ["present", "half_day", "late", "absent"].includes(json.status)
                ? json.status
                : "",
          mode: json.status === "work_from_home" ? "work_from_home" : json.mode,
        });
      }
    } catch (e) {
      if (save) setError((e as Error).message);
      else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function changeDraft(next: Day) {
    setOverride(null);
    setConfirmed(false);
    setDraft(next);
  }
  const idle = draft && ["absent", "on_leave"].includes(draft.status);
  // Typing a time on an absent day makes it a present day.
  function setTime(k: "start" | "end", v: string) {
    if (!draft) return;
    changeDraft({ ...draft, [k]: v, status: v && (!draft.status || draft.status === "absent") ? "present" : draft.status });
  }
  const field = "block mt-1 rounded-md border bg-background px-2 py-2 w-full min-w-0";
  return (
    <>
      <button
        type="button"
        aria-label={"Correct attendance " + date}
        disabled={busy}
        className="text-xs text-purple-700 underline"
        onClick={() => submit(false)}
      >
        {label}
      </button>
      {day && draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setDay(null);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-auto text-sm">
            <DialogHeader>
              <DialogTitle>{asCorrection ? "Correct" : "Edit"} attendance · {date}</DialogTitle>
            </DialogHeader>
            <p>
              <strong>{day.name}</strong> · {day.status.replaceAll("_", " ")} · {day.mode.replaceAll("_", " ")} ·{" "}
              {day.start || "—"} – {day.end || "—"} {day.overnight ? "next day" : ""} IST
            </p>
            <p>
              {day.leaves.join(", ") || "No approved leave"} ·{" "}
              <a className="underline" target="_blank" rel="noreferrer" href={profileLink(employee, "leaves")}>
                Review leave
              </a>
            </p>
            {day.full ? (
              <p>
                Keep full-day leave and invalidate the incorrect work record. If work is genuine, correct the leave
                first.
              </p>
            ) : (
              <>
                <label>
                  Status
                  <select
                    className={field}
                    value={draft.status}
                    onChange={(e) =>
                      changeDraft({ ...draft, status: e.target.value, ...(e.target.value === "absent" ? { start: "", end: "" } : {}) })
                    }
                  >
                    <option value="" disabled>
                      Choose status
                    </option>
                    {["present", "late", "half_day", "absent"].map((s) => (
                      <option value={s} key={s}>
                        {s.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {(["start", "end"] as const).map((k) => (
                    <label key={k}>
                      {k === "start" ? "Check in" : "Check out"} (IST)
                      <input
                        type="time"
                        className={field}
                        value={draft[k]}
                        onChange={(e) => setTime(k, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                {!idle && (
                  <>
                    <label>
                      Work mode
                      <select
                        className={field}
                        value={draft.mode}
                        onChange={(e) => changeDraft({ ...draft, mode: e.target.value })}
                      >
                        <option value="office">Office</option>
                        <option value="work_from_home">Work from home</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0"
                        checked={draft.overnight}
                        onChange={(e) => changeDraft({ ...draft, overnight: e.target.checked })}
                      />
                      Check out next day
                    </label>
                    <p>
                      Enter the check-in time, and the check-out time if they have left. Leave both blank for a
                      status-only correction.
                    </p>
                  </>
                )}
              </>
            )}
            {(idle || (!draft.start && !draft.end)) && (day.start || day.end) && (
              <p className="text-amber-700">
                This clears punches and worked minutes from attendance. Original values remain in the audit log.
              </p>
            )}
            <label className="flex items-start justify-between gap-3 rounded-md border p-3">
              <span>
                <span className="block font-medium">Mark as a correction</span>
                <span className="block text-xs text-muted-foreground">
                  Off: a normal edit, for example fixing our own mistake. On: recorded as a correction with a reason and shown to them as Corrected.
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={asCorrection}
                aria-label="Mark as a correction"
                onClick={() => setAsCorrection((v) => !v)}
                className={"relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors " + (asCorrection ? "bg-primary" : "bg-muted-foreground/30")}
              >
                <span className={"inline-block h-4 w-4 rounded-full bg-white shadow transition-transform " + (asCorrection ? "translate-x-4" : "translate-x-0.5")} />
              </button>
            </label>
            <label>
              {asCorrection ? "Correction reason" : "Note (optional)"}
              <textarea
                className={field}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {override && (
              <div className="rounded-md border border-amber-400 p-3 space-y-2">
                <p role="alert">{override.message}</p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 shrink-0" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I
                  confirm the attendance override
                </label>
              </div>
            )}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button
              disabled={busy || (asCorrection && !reason.trim()) || !draft.status || (!!override && !confirmed)}
              onClick={() => submit(true)}
            >
              {day.full ? "Keep leave and clear work" : asCorrection ? "Save correction" : "Save"}
            </Button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
