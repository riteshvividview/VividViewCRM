"use client";
import { noticeDays } from "@/lib/hrms/notice";
import { saveWithPayrollWarning } from "./payroll-warning";
import { DepartureDialog, type Departure } from "@/components/hrms/departure-dialog";
import { profileLink } from "./employee-scope";
import { useFeature } from "@/lib/supabase/profile-context";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtINR } from "./resource-manager";
import { toast } from "sonner";

interface Exit extends Departure {
  status: string;
  employment_started_on?: string;
  next_joined_on?: string;
}
interface Summary {
  canSettle?:boolean;
  canCorrect: boolean;
  exits: Exit[];
  assets: { name: string }[];
  tasks: { title: string; lifecycle_exit_id?: string | null }[];
  loans: { outstanding: number }[];
  expenses: { amount: number; status: string }[];
  payouts: { amount: number }[];
  slip?: { net_salary: number; status: string; period_to: string };
}
type Employee = { id: string; status: string; date_of_exit: string | null; notice_period_days?: number | null; probation_notice_days?: number | null; probation_end_date?: string | null };

export function EmploymentActions({ employee: e, reload }: { employee: Employee; reload: () => Promise<void> }) {
  const [correction, setCorrection] = useState<Exit>();
  const [info, setInfo] = useState<Summary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [version, refresh] = useState(0);
  const loansEnabled = useFeature("hrms_loans");
  const url = "/api/hrms/employees/" + e.id;
  useEffect(() => {
    let current = true;
    setInfo(undefined);
    fetch(url + "?settlement=1")
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        if (current) {
          setInfo(data);
          setDate(
            data.exits.find((x: Exit) => ["requested", "approved"].includes(x.status))?.last_working_day ?? "",
          );
          setAmount(
            String(
              data.exits.find((x: Exit) => x.status === "completed" && x.fnf_status !== "settled")?.fnf_amount ??
                "",
            ),
          );
        }
      })
      .catch((err) => {
        if (current) setError(err.message);
      });
    return () => {
      current = false;
    };
  }, [url, version]);
  const exits = "/api/hrms/records/exits";
  async function save(label: string, path: string, body: object, patch = false) {
    if (!window.confirm(label + "? Login access stays unchanged.")) return;
    setBusy(true);
    setError("");
    try {
      const r = await saveWithPayrollWarning(path, {
        method: patch ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error((await r.json()).error);
      toast.success("Employment updated");
      setReason("");
      refresh((n) => n + 1);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!info) return <p role="status">{error || "Loading employment history…"}</p>;
  const previous = new Set(info.exits.filter(x => x.next_joined_on).map(x => x.id));
  const currentTasks = info.tasks.filter(t => !t.lifecycle_exit_id || !previous.has(t.lifecycle_exit_id));
  const priorCount = (id:string) => info.tasks.filter(t => t.lifecycle_exit_id === id).length;
  const open = info.exits.find((x) => ["requested", "approved"].includes(x.status));
  const pending = info.exits.find((x) => x.status === "completed" && x.fnf_status !== "settled");
  const left = ["inactive", "terminated"].includes(e.status) || !!(e.status === "active" && e.date_of_exit);
  const outstanding = info.loans.reduce((n, l) => n + Number(l.outstanding), 0);
  const claims = info.expenses.filter((c) => c.status === "approved").reduce((n, c) => n + Number(c.amount), 0);
  const payouts = info.payouts.reduce((n, p) => n + Number(p.amount), 0);
  return (
    <fieldset disabled={busy} className="space-y-5 text-sm rounded-xl border p-5 bg-card">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-semibold">Employment and exit</h3>
        <a className="underline" href="/dashboard/hrms/exits">
          All exits
        </a>
      </div>
      <p>
        Login access is managed separately in User Management. Notice period:{" "}
        {noticeDays(e).days} days{noticeDays(e).inProbation ? " (in probation)" : ""}.
      </p>
      {left && !open && (
        <p>
          Revive reverses an unsettled exit or restores an inactive employee. Rehire starts a new period after
          settlement. Review any previous salary due first.
        </p>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <label>
          {left && !open ? "Rejoining date" : "Last working day"}
          <Input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
        </label>
        <label>
          Reason
          <Input value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {open ? (
          <>
            <Button
              disabled={!date}
              onClick={() =>
                save(
                  "Confirm notice and last day",
                  exits + "/" + open.id,
                  { status: "approved", last_working_day: date },
                  true,
                )
              }
            >
              {open.status === "approved" ? "Update last day" : "Approve notice"}
            </Button>
            <Button
              variant="outline"
              onClick={() => save("Withdraw resignation", exits + "/" + open.id, { status: "withdrawn" }, true)}
            >
              Withdraw resignation
            </Button>
            {open.status === "approved" && (
              <Button
                disabled={!date || date !== open.last_working_day}
                onClick={() =>
                  save("Complete departure on " + date, exits + "/" + open.id, { status: "completed" }, true)
                }
              >
                Complete exit
              </Button>
            )}
          </>
        ) : left ? (
          <>
            <Button
              disabled={!reason.trim()}
              onClick={() =>
                save("Restore the previous employment and undo its exit", url, { action: "revive", reason })
              }
            >
              Revive employee
            </Button>
            {e.date_of_exit && (
              <Button
                variant="outline"
                disabled={!date || !reason.trim()}
                onClick={() =>
                  save("Confirm prior payroll has been reconciled. Start new employment on " + date, url, {
                    action: "rehire",
                    reason,
                    joined: date,
                  })
                }
              >
                Rehire
              </Button>
            )}
          </>
        ) : (
          <>
            <Button
              disabled={!date}
              onClick={() =>
                save("Start notice", exits, {
                  employee_id: e.id,
                  status: "approved",
                  exit_type: "resignation",
                  last_working_day: date,
                  reason,
                })
              }
            >
              Start notice
            </Button>
            <Button
              variant="outline"
              disabled={!reason.trim()}
              onClick={() => save("Make inactive", url, { action: "inactive", reason })}
            >
              Make inactive
            </Button>
          </>
        )}
      </div>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      <h3 className="font-semibold">Full and final settlement</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <a className="hover:underline" href={profileLink(e.id, "payroll")}>
          Latest payslip ·{" "}
          {info.slip
            ? fmtINR(info.slip.net_salary) + " (" + info.slip.status + ", " + info.slip.period_to + ")"
            : "None"}
        </a>
        <a className="hover:underline" href={profileLink(e.id, "expenses")}>
          Approved expenses · {fmtINR(claims)} · {info.expenses.filter((c) => c.status === "pending").length}{" "}
          pending
        </a>
        {loansEnabled ? (
          <a className="hover:underline" href={profileLink(e.id, "loans")}>
            Outstanding loans · {fmtINR(outstanding)}
          </a>
        ) : (
          <span>Outstanding loans · {fmtINR(outstanding)}</span>
        )}
        <a className="hover:underline" href={profileLink(e.id, "leaves")}>
          Pending leave payout · {fmtINR(payouts)}
        </a>
        <a className="hover:underline" href={profileLink(e.id, "assets")}>
          Assigned assets · {info.assets.map((a) => a.name).join(", ") || "None"}
        </a>
        <a className="hover:underline" href={profileLink(e.id, "offboarding")}>
          Open offboarding tasks · {currentTasks.length}
        </a>
      </div>
      {pending && info.canSettle!==false && (
        <>
          <p>
            Record the final amount only after checking salary, recoveries and payment. This does not issue payment
            or add another payroll earning.
          </p>
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label="Final settlement amount"
              type="number"
              min="0"
              step=".01"
              className="max-w-48"
              value={amount}
              onChange={(ev) => setAmount(ev.target.value)}
            />
            <Button
              disabled={amount === "" || Number(amount) < 0}
              onClick={() =>
                save(
                  "Confirm settlement of " + fmtINR(Number(amount)),
                  exits + "/" + pending.id,
                  { fnf_amount: Number(amount), fnf_status: "settled" },
                  true,
                )
              }
            >
              Confirm settled
            </Button>
          </div>
        </>
      )}
      {info.exits.map((x) => (
        <p key={x.id} className="border-t pt-2 capitalize">
          {x.exit_type?.replace("_", " ")} · {x.status} ·{" "}
          {x.employment_started_on && x.employment_started_on + " to "} {x.last_working_day || "No date"} ·{" "}
          {x.fnf_status} {x.fnf_amount != null && fmtINR(x.fnf_amount)}
          {x.next_joined_on && " · Rejoined " + x.next_joined_on}
          {x.next_joined_on && priorCount(x.id) > 0 && (
            <a className="block normal-case text-amber-700 underline" href={profileLink(e.id, "offboarding")}>
              Previous employment · {priorCount(x.id)} unfinished offboarding {priorCount(x.id) === 1 ? "task" : "tasks"}
            </a>
          )}
          {info.canCorrect && x.status === "completed" && (
            <Button size="sm" variant="outline" onClick={() => setCorrection(x)}>
              Correct completed exit
            </Button>
          )}
        </p>
      ))}
      {correction && (
        <DepartureDialog
          id={e.id}
          name={correction.last_working_day ?? "Exit"}
          exit={correction}
          close={() => setCorrection(undefined)}
          onSaved={() => {
            setCorrection(undefined);
            refresh((v) => v + 1);
            void reload();
          }}
        />
      )}
    </fieldset>
  );
}
