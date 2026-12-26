"use client";
import { saveWithPayrollWarning } from "./payroll-warning";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

export type Departure = {
  id: string;
  updated_at: string | null;
  exit_type: string;
  resignation_date: string | null;
  last_working_day: string | null;
  fnf_status: string;
  fnf_amount: number | null;
};

export function DepartureDialog({
  id,
  name,
  exit,
  close,
  onSaved,
}: {
  id: string;
  name: string;
  exit?: Departure;
  close: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState(exit?.exit_type ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
  const [day, setDay] = useState(exit?.last_working_day ?? "");
  const title = exit ? "Correct completed exit" : "Mark as left";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>
            {title} · {name}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4 text-sm"
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setBusy(true);
            setError("");
            try {
              const res = await saveWithPayrollWarning("/api/hrms/employees/" + id, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: exit ? "correct" : "left",
                  id: exit?.id,
                  expected: exit?.updated_at,
                  exit_type: type,
                  last_working_day: day,
                  resignation_date: data.get("resigned"),
                  reason: data.get("reason"),
                  fnf_amount: data.get("amount"),
                }),
              });
              if (!res.ok) throw new Error((await res.json()).error || "Unable to save departure");
              toast.success(exit ? "Correction recorded" : "Departure recorded");
              onSaved();
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Exit type
            <select
              required
              className="block w-full rounded border p-2 bg-background"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">Choose type</option>
              <option value="resignation">Resignation</option>
              <option value="termination">Termination</option>
              <option value="retirement">Retirement</option>
              <option value="contract_end">Contract end</option>
            </select>
          </label>
          <label>
            Last working day
            <Input type="date" required value={day} max={today} onChange={(e) => setDay(e.target.value)} />
          </label>
          {type === "resignation" && (
            <label>
              Resignation date
              <Input
                type="date"
                name="resigned"
                required
                max={day || today}
                defaultValue={exit?.resignation_date ?? ""}
              />
            </label>
          )}
          {exit?.fnf_status === "settled" && (
            <label>
              Settled amount (INR)
              <Input
                name="amount"
                required
                type="number"
                min="0"
                step="0.01"
                defaultValue={exit.fnf_amount ?? ""}
              />
            </label>
          )}
          <label>
            {exit ? "Reason for correction" : "Reason"}
            <Input name="reason" required pattern=".*\S.*" maxLength={500} />
          </label>
          <p>
            Review affected payroll drafts and final settlement. Approved payroll and login access stay unchanged.
            This action is logged.
          </p>
          {error && (
            <p role="alert" className="text-red-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={busy} type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button disabled={busy} variant="destructive" type="submit">
              {busy ? "Saving…" : title}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
