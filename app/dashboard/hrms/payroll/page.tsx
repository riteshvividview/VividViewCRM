"use client";

import { SortSelect } from "@/components/shared/sort-select";
import { sortPeople, type SortKey } from "@/lib/sort-people";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { IndianRupee, Users, TrendingUp, CheckCircle, PlayCircle, Settings2, Eye, Trash2, Loader2, Printer } from "@/components/shared/fa-icons";
import { toast } from "sonner";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusPill, fmtINR } from "@/components/hrms/resource-manager";
import { PayslipView, MONTHS } from "@/components/hrms/payslip-view";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { PayrollPayments, type PaymentMap } from "@/components/hrms/payroll-payments";
import { PayrollReview } from "@/components/hrms/payroll-review";
import type { PayOptions } from "@/lib/hrms/pay-review";
import MyPayslipsPage from "../payslips/page";

interface PayrollRun {
  id: string; month: number; year: number; status: string;
  total_gross: number; total_deductions: number; total_net: number; employee_count: number; processed_at: string | null;
  review_plan?: { version?:number; slips?:{employee_id:string;net_salary:number}[]; options: PayOptions; excluded?:{id:string;reason:string}[]; evidence?:{people:{id:string;name:string}[]} };
  employee_payments?:PaymentMap;
  payment_revision?:number;
  payment_confirmed_at?:string|null;
  exclusion_resolutions?:Record<string,{reference:string}>;
  period_from?: string | null; period_to?: string | null;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Slip = Record<string, any>;
const shortDay = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
type Settings = Record<string, number | boolean | string>;

const SETTING_FIELDS: { key: string; label: string; type: "number" | "boolean" | "month" }[] = [
  { key: "basic_percent", label: "Basic (% of CTC, if not set on employee)", type: "number" },
  { key: "hra_percent", label: "HRA (% of basic)", type: "number" },
  { key: "pf_enabled", label: "Provident Fund (12%)", type: "boolean" },
  { key: "pf_wage_cap", label: "PF wage ceiling (₹)", type: "number" },
  { key: "esi_enabled", label: "ESI (0.75%)", type: "boolean" },
  { key: "esi_gross_limit", label: "ESI gross limit (₹/month)", type: "number" },
  { key: "pt_enabled", label: "Professional Tax", type: "boolean" },
  { key: "pt_from_month", label: "PT starts from (payroll month)", type: "month" },
  { key: "pt_amount", label: "PT above ₹20,000 gross (₹/month)", type: "number" },
  { key: "pt_threshold", label: "₹150 PT applies above gross (₹)", type: "number" },
  { key: "tds_enabled", label: "Income tax TDS (new regime)", type: "boolean" },
  { key: "wfh_cut_percent", label: "Work from home pay cut (% of a day's pay)", type: "number" },
];

function HrPayroll() {
  const canApprove=useShellProfile()?.role==="super_admin";
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const now = new Date();
  const [period, setPeriod] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [review, setReview] = useState<PayrollRun | null>(null);
  const [viewRun, setViewRun] = useState<PayrollRun | null>(null);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [slipSort, setSlipSort] = useState<SortKey>("id_asc");
  const [openSlip, setOpenSlip] = useState<Slip | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/hrms/payroll/runs");
    const json = await res.json();
    if (!res.ok) toast.error(json.error);
    setRuns(json.runs ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  // Opened from HRMS settings.
  const wantSettings = useSearchParams().get("settings") === "1";
  useEffect(() => { if (wantSettings) openSettings(); }, [wantSettings]); // eslint-disable-line react-hooks/exhaustive-deps

  async function call(url: string, init: RequestInit, key: string, ok: string) {
    setBusy(key);
    try {
      const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
      const json = await res.json();
      if (!res.ok) {
        if(/payment (records|status) changed|refresh payments/i.test(json.error??""))await load();
        throw new Error(json.error ?? "Failed");
      }
      toast.success(ok);
      await load();
      return json;
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function createRun() {
    const [y, m] = period.split("-").map(Number);
    await call("/api/hrms/payroll/runs", { method: "POST", body: JSON.stringify({ month: m, year: y }) }, "create", `Run for ${MONTHS[m - 1]} ${y} created`);
  }

  async function openRun(run: PayrollRun) {
    setViewRun(run);
    setSlips([]);
    const res = await fetch(`/api/hrms/payroll/payslips?run_id=${run.id}`);
    setSlips((await res.json()).payslips ?? []);
  }

  async function openSettings() {
    const res = await fetch("/api/hrms/payroll/settings");
    setSettings((await res.json()).settings ?? {});
  }

  async function saveSettings() {
    await call("/api/hrms/payroll/settings", { method: "PUT", body: JSON.stringify(settings) }, "settings", "Payroll settings saved");
    setSettings(null);
  }

  async function resolveExclusion(run:PayrollRun, employeeId:string){
    const reference=window.prompt("How was this exclusion resolved? Enter a note or payment reference. This will not issue a payment.");
    if(!reference?.trim())return;
    await call("/api/hrms/payroll/runs/"+run.id,{method:"POST",body:JSON.stringify({
      action:"resolve_exclusion",employee_id:employeeId,reference,revision:run.processed_at
    })},run.id,"Exclusion resolved");
  }
  const paymentParam=useSearchParams().get("payments");
  const [paymentId,setPaymentId]=useState(paymentParam??"");
  const payment=canApprove?runs.find(r=>r.id===paymentId && r.status==="approved" && r.review_plan?.version===2):undefined;
  const latest = runs[0];
  const paidThisYear = runs.filter(r=>r.status==="approved" && r.year===now.getFullYear())
    .reduce((sum,r)=>sum+(r.review_plan?.version===2
      ? Object.values(r.employee_payments??{}).reduce((n,p)=>n+Number(p.amount),0)
      : Number(r.total_net)),0);
  const outstanding=runs.filter(r=>r.status==="approved").reduce((n,r)=>n+
    (r.review_plan?.excluded??[]).filter(x=>!r.exclusion_resolutions?.[x.id]).length,0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payroll"
        subtitle="Review the month, save draft payslips and approve. Confirm payment after the transfer clears."
        actions={<>
          <Button size="sm" variant="outline" onClick={openSettings}><Settings2 className="h-4 w-4 mr-1.5" />Statutory settings</Button>
        </>}
      />

      {!loading && paymentId && !payment && <p className="text-sm">Payment controls are available to super admins for reviewed, approved runs only.</p>}
      {outstanding>0 && <p role="status" className="text-amber-700">{outstanding} unresolved exclusions from approved payroll. Review these before starting another run.</p>}
      {runs.map(run=>run.review_plan?.excluded?.length ? <details key={run.id} className="rounded-xl border p-4 text-sm">
        <summary className="cursor-pointer font-medium">{MONTHS[run.month-1]} {run.year} · {run.review_plan.excluded.filter(x=>!run.exclusion_resolutions?.[x.id]).length} outstanding exclusions</summary>
        {run.review_plan.excluded.map(x=><div key={x.id} className="flex flex-wrap items-center gap-3 pt-3">
          <a className="underline" href={"/dashboard/hrms/employees/"+x.id+"?tab=payroll"}>{run.review_plan?.evidence?.people.find(person=>person.id===x.id)?.name||"Employee"}</a>
          <span>{x.reason}</span>
          {run.exclusion_resolutions?.[x.id]?<span>Resolved · {run.exclusion_resolutions[x.id].reference}</span>:
            run.status==="approved" && canApprove && <Button size="sm" variant="outline" disabled={!!busy} onClick={()=>resolveExclusion(run,x.id)}>Record resolution</Button>}
        </div>)}
      </details>:null)}
      {latest && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: "Gross", value: fmtINR(latest.total_gross), icon: IndianRupee },
            { label: "Deductions", value: fmtINR(latest.total_deductions), icon: TrendingUp },
            { label: "Net payout", value: fmtINR(latest.total_net), icon: CheckCircle },
            { label: "Employees", value: latest.employee_count ?? 0, icon: Users },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">{s.label}<s.icon className="h-4 w-4" /></div>
              <p className="text-xl font-bold mt-2">{s.value}</p>
              <p className="text-xs text-muted-foreground">{MONTHS[latest.month - 1]} {latest.year}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <div className="grid gap-1.5">
          <Label>Pay month</Label>
          <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 w-44" />
        </div>
        <Button size="sm" onClick={createRun} disabled={busy === "create"}>New payroll run</Button>
        {review && <PayrollReview run={review} close={() => setReview(null)} saved={load} />}
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-5 py-3 border-b flex items-center justify-between">
          <h3 className="font-semibold">Payroll runs</h3>
          <p className="text-sm text-muted-foreground">Paid this year: {fmtINR(paidThisYear)}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
              <th className="text-left px-5 py-2.5">Period</th><th className="text-left px-5 py-2.5">Employees</th>
              <th className="text-right px-5 py-2.5 hidden md:table-cell">Gross</th><th className="text-right px-5 py-2.5 hidden md:table-cell">Deductions</th>
              <th className="text-right px-5 py-2.5">Net</th><th className="text-left px-5 py-2.5">Status</th><th />
            </tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="py-10 text-center"><Loader2 className="h-5 w-5 animate-spin inline" /></td></tr>
              ) : runs.length === 0 ? (
                <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">No payroll runs yet.</td></tr>
              ) : runs.map((run) => (
                <tr key={run.id} className="border-b last:border-0">
                  <td className="px-5 py-2.5 font-medium">{MONTHS[run.month - 1]} {run.year}
                    {run.period_from && run.period_to && <p className="text-xs font-normal text-muted-foreground">{shortDay(run.period_from)} to {shortDay(run.period_to)}</p>}</td>
                  <td className="px-5 py-2.5">{run.employee_count || "—"}</td>
                  <td className="px-5 py-2.5 text-right hidden md:table-cell">{fmtINR(run.total_gross)}</td>
                  <td className="px-5 py-2.5 text-right hidden md:table-cell text-red-600">{fmtINR(run.total_deductions)}</td>
                  <td className="px-5 py-2.5 text-right font-semibold">{fmtINR(run.total_net)}</td>
                  <td className="px-5 py-2.5"><StatusPill value={run.payment_confirmed_at?"paid":Object.keys(run.employee_payments??{}).length?"partially_paid":run.status} /></td>
                  <td className="px-5 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      {run.status !== "approved" && (
                        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy === run.id}
                          onClick={() => setReview(run)}>
                          <PlayCircle className="h-3.5 w-3.5 mr-1" />Review
                        </Button>
                      )}
                      {run.status==="approved" && run.review_plan?.version===2 && canApprove &&
                        <Button size="sm" disabled={!!busy} onClick={()=>setPaymentId(run.id)}>Payments</Button>}
                      {run.status === "completed" && canApprove && (
                        <Button size="sm" className="h-7 text-xs" disabled={busy === run.id}
                          onClick={() => window.confirm("Approve and lock this run? Payslips become visible and loan EMIs are recorded. Confirm payment separately after transfer. Excluded employees: "+(run.review_plan?.excluded?.length??0)) &&
                            call(`/api/hrms/payroll/runs/${run.id}`, { method: "POST", body: JSON.stringify({ action: "approve", revision:run.processed_at }) }, run.id, "Payroll approved")}>
                          Approve
                        </Button>
                      )}
                      {run.employee_count > 0 && (
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="View payslips" onClick={() => openRun(run)}><Eye className="h-3.5 w-3.5" /></Button>
                      )}
                      {run.status !== "approved" && (
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-red-600" title="Delete"
                          onClick={() => window.confirm("Delete this run and its payslips?") && call(`/api/hrms/payroll/runs/${run.id}${run.processed_at ? "?revision="+encodeURIComponent(run.processed_at) : ""}`, { method: "DELETE" }, run.id, "Run deleted")}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {payment && <Dialog open onOpenChange={open=>{if(!open&&!busy)setPaymentId("")}}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-auto">
          <DialogHeader><DialogTitle>Payments · {MONTHS[payment.month-1]} {payment.year}</DialogTitle></DialogHeader>
          <PayrollPayments key={payment.id} revision={payment.payment_revision} items={payment.review_plan?.slips??[]}
            people={payment.review_plan?.evidence?.people??[]} paid={payment.employee_payments??{}} busy={!!busy}
            submit={async(ids,reference,undo)=>!!(await call("/api/hrms/payroll/runs/"+payment.id,{
              method:"POST",body:JSON.stringify({action:undo?"undo_payment":"pay",employee_ids:ids,reference,
              revision:payment.processed_at,payment_revision:payment.payment_revision})
            },payment.id,undo?"Payment reopened":"Payments confirmed"))}/>
        </DialogContent>
      </Dialog>}
      {/* Run payslips */}
      <Dialog open={!!viewRun} onOpenChange={(o) => !o && setViewRun(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Payslips — {viewRun && `${MONTHS[viewRun.month - 1]} ${viewRun.year}`}</DialogTitle></DialogHeader>
          <div className="flex justify-end"><SortSelect value={slipSort} onChange={setSlipSort} keys={["id_asc", "id_desc", "name_asc", "name_desc"]} className="w-[170px] h-9" /></div>
          <table className="w-full text-sm">
            <thead><tr className="border-b text-xs uppercase text-muted-foreground">
              <th className="text-left py-2">Employee</th><th className="text-right">Paid days</th><th className="text-right">Gross</th><th className="text-right">Deductions</th><th className="text-right">Net</th><th>Status</th><th />
            </tr></thead>
            <tbody>
              {sortPeople(slips, slipSort, { code: (s) => s.employee?.employee_code, name: (s) => s.employee?.profiles?.full_name ?? s.employee?.full_name }).map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="py-2"><a className="underline" href={"/dashboard/hrms/employees/"+s.employee_id+"?tab=payroll"}>{s.employee?.profiles?.full_name ?? s.employee?.full_name ?? s.employee?.employee_code}</a></td>
                  <td className="text-right">{s.days_worked}/{s.days_in_month}</td>
                  <td className="text-right">{fmtINR(s.gross_salary)}</td>
                  <td className="text-right text-red-600">{fmtINR(s.total_deductions)}</td>
                  <td className="text-right font-semibold">{fmtINR(s.net_salary)}</td><td><StatusPill value={s.status}/></td>
                  <td className="text-right"><Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpenSlip(s)}>View</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </DialogContent>
      </Dialog>

      <Dialog open={!!openSlip} onOpenChange={(o) => !o && setOpenSlip(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {openSlip && <PayslipView slip={openSlip} />}
          <DialogFooter><Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1.5" />Print</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Settings */}
      <Dialog open={!!settings} onOpenChange={(o) => !o && setSettings(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Statutory & salary settings</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            {settings && SETTING_FIELDS.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-3">
                <Label className="font-normal">{f.label}</Label>
                {f.type === "boolean" ? (
                  <input type="checkbox" checked={!!settings[f.key]} onChange={(e) => setSettings({ ...settings, [f.key]: e.target.checked })} />
                ) : f.type === "month" ? (
                  <Input type="month" className="h-8 w-36" value={String(settings[f.key] ?? "")} onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })} />
                ) : (
                  <Input type="number" className="h-8 w-28" value={String(settings[f.key] ?? "")} onChange={(e) => setSettings({ ...settings, [f.key]: Number(e.target.value) })} />
                )}
              </div>
            ))}
          </div>
          <DialogFooter><Button onClick={saveSettings} disabled={busy === "settings"}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PayrollPage() {
  const profile = useShellProfile();
  const isHR = profile?.role === "super_admin" || profile?.role === "hr";
  return isHR ? <HrPayroll /> : <MyPayslipsPage />;
}
