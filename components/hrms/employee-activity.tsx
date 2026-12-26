"use client";
import { useEffect, useState } from "react";
import { fmtINR } from "./resource-manager";

type Change = { before: number; after: number };
interface Entry {
  id: string;
  action: string;
  created_at: string;
  description?: string;
  performed_by_profile?: { full_name: string };
  changes?: {
    salary_ctc?: Change;
    salary_basic?: Change;
    date?:string; before?:{status?:string}; after?:{status?:string};
    previous_status?: string;
    previous_exit?: string;
    run?:string;
    amount?:number;
    joined?: string;
    exit_status?: string;
  };
}

export function EmployeeActivity({ id }: { id: string }) {
  const [items, setItems] = useState<Entry[]>([]);
  const [status, setStatus] = useState("Loading activity…");
  const [salary, setSalary] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(
      "/api/hrms/attendance/biometric/audit-logs?entity_type=employee&limit=200&entity_id=" +
        encodeURIComponent(id),
      { signal: controller.signal },
    )
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        setItems(data.audit_logs);
        setStatus("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setStatus(e.message);
      });
    return () => controller.abort();
  }, [id]);
  const visible = items.filter((x) => !salary || x.changes?.salary_ctc || x.changes?.salary_basic);
  return (
    <section className="rounded-xl border bg-card p-5 text-sm space-y-3">
      <div className="flex justify-between flex-wrap gap-2">
        <h3 className="font-semibold">Recent employee activity</h3>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={salary} onChange={(e) => setSalary(e.target.checked)} />
          Salary changes only
        </label>
      </div>
      <p className="text-muted-foreground">
        {status || "Latest 200 entries. Salary amounts appear when recorded at the time of the edit."}
      </p>
      {!status && !visible.length && <p>No matching entries.</p>}
      {visible.map((entry) => {
        const c = entry.changes;
        return (
          <article key={entry.id} className="border-t pt-3 space-y-1">
            <div className="flex flex-wrap justify-between gap-2">
              <strong className="capitalize">
                {entry.action.replaceAll("_", " ")} {c?.exit_status && " · " + c.exit_status}
              </strong>
              <span className="text-muted-foreground">
                {entry.performed_by_profile?.full_name} ·{" "}
                {new Date(entry.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
              </span>
            </div>
            {entry.description && <p className="break-words">{entry.description}</p>}
            {c?.run&&<a className="underline" href={"/dashboard/hrms/payroll?payments="+c.run}>Payroll run · {fmtINR(c.amount??0)}</a>}
            {entry.action==="attendance_corrected" && c?.date && <a className="block underline" href={"/dashboard/hrms/attendance?tab=calendar&employee_id="+id+"&year="+c.date.slice(0,4)+"&month="+c.date.slice(5,7)}>
              {c.date} · {c.before?.status} → {c.after?.status}
            </a>}
            {c?.previous_status && (
              <p>
                Previous status · {c.previous_status.replaceAll("_", " ")}{" "}
                {c.previous_exit && " · Exit " + c.previous_exit} {c.joined && " · Rejoined " + c.joined}
              </p>
            )}
            {(["salary_ctc", "salary_basic"] as const).map((k) => {
              const change = c?.[k];
              return change && change.after != null ? (
                <p key={k}>
                  {k === "salary_ctc" ? "Annual CTC" : "Annual basic"} · {fmtINR(change.before)} →{" "}
                  {fmtINR(change.after)}
                </p>
              ) : null;
            })}
          </article>
        );
      })}
    </section>
  );
}
