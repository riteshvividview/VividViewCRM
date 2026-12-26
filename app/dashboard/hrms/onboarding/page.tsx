"use client";

import { useEmployeeScope } from "@/components/hrms/employee-scope";

import { useRef,useState } from "react";
import { CheckCircle2, Circle, ListPlus, Loader2 } from "@/components/shared/fa-icons";
import { toast } from "sonner";
import { ResourceManager, fmtDate, empName, type Row } from "@/components/hrms/resource-manager";
import { useHrOptions } from "@/components/hrms/use-hr-options";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const OWNERS = ["hr", "it", "manager", "employee", "finance"].map((v) => ({ value: v, label: v.toUpperCase() === "HR" || v === "it" ? v.toUpperCase() : v }));

// Keka-style default templates applied to an employee in one click.
const TEMPLATES: Record<"onboarding" | "offboarding", { title: string; owner: string; offsetDays: number }[]> = {
  onboarding: [
    { title: "Send offer letter & collect acceptance", owner: "hr", offsetDays: -7 },
    { title: "Collect ID, PAN, Aadhaar & bank details", owner: "employee", offsetDays: 0 },
    { title: "Create email & system accounts", owner: "it", offsetDays: 0 },
    { title: "Issue laptop and ID card", owner: "it", offsetDays: 0 },
    { title: "Assign shift & leave policy", owner: "hr", offsetDays: 0 },
    { title: "Team introduction & buddy assignment", owner: "manager", offsetDays: 1 },
    { title: "Policy handbook acknowledgement", owner: "employee", offsetDays: 3 },
    { title: "30-day check-in", owner: "manager", offsetDays: 30 },
  ],
  offboarding: [
    { title: "Accept resignation & confirm last working day", owner: "hr", offsetDays: 0 },
    { title: "Knowledge transfer / handover", owner: "manager", offsetDays: 0 },
    { title: "Recover laptop, ID card & assets", owner: "it", offsetDays: 0 },
    { title: "Revoke system & email access", owner: "it", offsetDays: 0 },
    { title: "Exit interview", owner: "hr", offsetDays: 0 },
    { title: "Full & final settlement", owner: "finance", offsetDays: 15 },
    { title: "Issue relieving & experience letter", owner: "hr", offsetDays: 15 },
  ],
};

function TemplateApplier({ kind }: { kind: "onboarding" | "offboarding" }) {
  const person = useEmployeeScope();
  const { employees } = useHrOptions({ employees: !person });
  const [employeeId, setEmployeeId] = useState(person?.id ?? "");
  const [busy, setBusy] = useState(false);

  const applying=useRef(false);
  async function apply() {
    if (!employeeId||applying.current) return;
    applying.current=true;
    setBusy(true);
    try {
    const check=await fetch("/api/hrms/records/checklists?"+new URLSearchParams({kind,employee_id:employeeId}),{cache:"no-store"});
    const data=await check.json();
    if(!check.ok||!Array.isArray(data.records)||data.records.length>=1000)throw new Error("Unable to verify existing tasks. Refresh before retrying.");
    const titles=new Set(data.records.filter((r:Row)=>!r.prior_exit&&r.employee_id===employeeId).map((r:Row)=>r.title.trim().toLowerCase()));
    const missing=TEMPLATES[kind].filter(t=>!titles.has(t.title.trim().toLowerCase()));
    if(!missing.length){toast.info("All standard tasks are already on this checklist.");return;}
    const base = new Date();
    for (const t of missing) {
      const due = new Date(base.getTime() + t.offsetDays * 86400000).toISOString().slice(0, 10);
      const response = await fetch("/api/hrms/records/checklists", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employee_id: employeeId, kind, title: t.title, owner: t.owner, due_date: due }),
      });
      if (!response.ok) throw new Error("Could not add "+t.title+". Review existing tasks before retrying.");
    }
    toast.success("Added "+missing.length+" missing tasks");
    location.reload();
    } catch(e) {toast.error((e as Error).message);} finally {applying.current=false;setBusy(false);}
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <ListPlus className="h-4 w-4 text-purple-600" />
      <span className="text-sm">Start {kind} for</span>
      {person?<strong>{person.name}</strong>:<select disabled={busy} className="h-8 rounded-md border bg-background px-2 text-sm" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
        <option value="">Select employee…</option>
        {employees.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>}
      <Button size="sm" onClick={apply} disabled={!employeeId || busy}>
        {busy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Apply standard checklist
      </Button>
    </div>
  );
}

export default function OnboardingPage() {
  const person=useEmployeeScope();
  const [kind, setKind] = useState<"onboarding" | "offboarding">(person?.section==="offboarding"?"offboarding":"onboarding");

  return (
    <div className="space-y-4">
      {!person && <div className="flex gap-1.5">
        {(["onboarding", "offboarding"] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)}
            className={cn("px-4 py-1.5 rounded-full text-sm font-medium capitalize", kind === k ? "bg-purple-600 text-white" : "bg-muted text-muted-foreground")}>
            {k}
          </button>
        ))}
      </div>}
      <ResourceManager
        key={kind}
        resource="checklists"
        scope={{ kind }}
        title={kind === "onboarding" ? "Onboarding" : "Offboarding"}
        subtitle={kind === "onboarding" ? "Pre-joining and first-month checklists for new hires" : "New tasks follow the current exit. Exit date changes reschedule unfinished linked tasks. Withdrawing or reversing the exit removes unfinished linked tasks."}
        singular="Task"
        canCreate={(me) => me.isHR}
        headerExtra={<TemplateApplier kind={kind} />}
        fields={[
          { name: "employee_id", label: "Employee", type: "employee", required: true },
          { name: "title", label: "Task", type: "text", required: true },
          { name: "owner", label: "Owner", type: "select", options: OWNERS, defaultValue: "hr" },
          { name: "due_date", label: "Due date", type: "date" },
        ]}
        columns={[]}
        renderBody={(rows, { me, patch }) => {
          const groups = new Map<string, Row[]>();
          for (const r of rows) {
            const key = r.employee_id + "/" + (r.prior_exit?.id ?? "current");
            groups.set(key, [...(groups.get(key) ?? []), r]);
          }
          if (groups.size === 0) return <p className="text-center py-12 text-muted-foreground">No {kind} checklists yet.</p>;
          return (
            <div className="grid gap-4 lg:grid-cols-2">
              {Array.from(groups.entries()).sort(([,a],[,b]) => Number(!!a[0].prior_exit) - Number(!!b[0].prior_exit)).map(([key,items]) => {
                const prior = items[0].prior_exit;
                const done = items.filter((i) => i.done).length;
                return (
                  <div key={key} className="rounded-xl border bg-card p-4">
                    <div className="flex items-center justify-between">
                      <p className="font-semibold">{me.isHR && !person ? <a className="hover:underline" href={"/dashboard/hrms/employees/"+items[0].employee_id+"?tab=records&section="+kind}>{empName(items[0])}</a> : empName(items[0])}</p>
                      <span className="text-xs text-muted-foreground">{done}/{items.length} done</span>
                    </div>
                    {prior && <p className="text-sm text-amber-700">
                      Previous employment · ended {prior.last_working_day} · {items.length - done} still open
                    </p>}
                    <div className="h-1.5 rounded-full bg-muted mt-2 overflow-hidden">
                      <div className="h-full bg-green-500" style={{ width: `${(done / items.length) * 100}%` }} />
                    </div>
                    <ul className="mt-3 space-y-1.5">
                      {items.map((i) => (
                        <li key={i.id} className="flex items-start gap-2 text-sm">
                          <button
                            disabled={!me.isHR && i.employee_id !== me.employeeId}
                            onClick={() => patch(i, { done: !i.done })}
                            className="mt-0.5"
                          >
                            {i.done ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Circle className="h-4 w-4 text-muted-foreground" />}
                          </button>
                          <span className={cn("flex-1", i.done && "line-through text-muted-foreground")}>{i.title}</span>
                          <span className="text-[10px] uppercase text-muted-foreground">{i.owner}</span>
                          <span className="text-xs text-muted-foreground w-24 text-right">{fmtDate(i.due_date)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          );
        }}
      />
    </div>
  );
}
