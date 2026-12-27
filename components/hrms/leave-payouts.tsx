"use client";

import { useCallback, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faEllipsis, faCheck, faPen, faBan, faRotateLeft, faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtINR } from "@/components/hrms/resource-manager";
import { toast } from "sonner";

interface Due { employee_id: string; leave_type_id: string; year: number; name: string; leave: string; why: "year_end" | "leaving"; exit?: string | null; days: number; amount: number }
interface Payout {
  payroll_run_id?:string|null; note?: string | null;
  id: string; year: number; days: number; amount: number; status: string; hr_leave_types: { name: string } | null;
  hr_employees: { employee_code: string; full_name: string | null; profiles: { full_name: string } | null } | null;
}
type Ask = { kind: "paid_outside" | "skip" | "amount"; item: Due } | null;

const who = (p: Payout) => p.hr_employees?.profiles?.full_name ?? p.hr_employees?.full_name ?? p.hr_employees?.employee_code;

/** Unused Paid Leave that should be paid with the salary. Shown only when there is something to pay. */
export function LeavePayouts({employeeId,onChange}:{employeeId?:string;onChange?:()=>void}={}) {
  const [data, setData] = useState<{ due: Due[]; payouts: Payout[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(() => fetch("/api/hrms/leaves/payouts"+(employeeId?"?employee_id="+encodeURIComponent(employeeId):"")).then(async (r) => {
    if (!r.ok) throw new Error();
    setData(await r.json());
  }).catch(()=>toast.error("Could not load leave payouts")), [employeeId]);
  useEffect(() => { load(); }, [load]);

  async function call(init: RequestInit, done: string, query = "") {
    setBusy(true);
    const res = await fetch(`/api/hrms/leaves/payouts${query}`, { headers: { "Content-Type": "application/json" }, ...init });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {toast.success(done);onChange?.();} else toast.error(j.error ?? "Could not save");
    load();
    return res.ok;
  }
  const add = (items: Due[]) => call({ method: "POST", body: JSON.stringify({ items }) }, "Added to the next salary");

  function open(kind: "paid_outside" | "skip" | "amount", item: Due) {
    setAsk({ kind, item });
    setNote("");
    setAmount(kind === "amount" ? String(item.amount) : "");
  }
  async function confirm() {
    if (!ask) return;
    const body = ask.kind === "amount"
      ? { items: [ask.item], action: "salary", amount: Number(amount), note }
      : { items: [ask.item], action: ask.kind, note };
    const msg = ask.kind === "paid_outside" ? "Marked as already paid" : ask.kind === "skip" ? "Marked as not paid" : "Added to the next salary";
    if (await call({ method: "POST", body: JSON.stringify(body) }, msg)) setAsk(null);
  }

  const waiting = data?.payouts.filter((p) => p.status === "pending") ?? [];
  const settled = data?.payouts.filter((p) => p.status === "paid_outside" || p.status === "skipped") ?? [];
  if (!data || (!data.due.length && !waiting.length && !settled.length)) return null;
  const total = data.due.reduce((t, d) => t + d.amount, 0);
  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Unused leave to pay out</h2>
          <p className="text-xs text-muted-foreground">
            Unused Paid Leave is paid when someone leaves. One day is the monthly Basic divided by 30.
            {data.due.length > 0 && <> {data.due.length} waiting, {fmtINR(total)} in all.</>}
          </p>
        </div>
        {!employeeId && data.due.length > 1 && (
          <Button size="sm" disabled={busy}
            onClick={() => window.confirm(`Add the unused leave of ${data.due.length} people (${fmtINR(total)}) to the next salary?`) && add(data.due)}>
            Add all to the next salary
          </Button>
        )}
      </div>
      <ul className="divide-y text-sm">
        {data.due.map((d) => (
          <li key={d.employee_id + d.leave_type_id + d.year} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <a className="font-medium hover:underline" href={"/dashboard/hrms/employees/"+d.employee_id+"?tab=leaves"}>{d.name}</a>{" "}
              <span className="text-muted-foreground">{d.days} {d.leave}, {d.why === "leaving" ? exitLabel(d.exit) : `unused from ${d.year}`}</span>
            </span>
            <span className="tabular-nums font-medium">{fmtINR(d.amount)}</span>
            <Button size="sm" variant="outline" className="h-8 min-h-0" disabled={busy} onClick={() => add([d])}>Add to salary</Button>
            <Button size="sm" variant="outline" className="h-8 min-h-0" disabled={busy} onClick={() => open("paid_outside", d)}>
              <FontAwesomeIcon icon={faCheck} className="mr-1.5 h-3 w-3 text-emerald-600" />Already paid
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="h-8 w-8" disabled={busy} aria-label="More options"><FontAwesomeIcon icon={faEllipsis} className="h-3.5 w-3.5" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => open("amount", d)}><FontAwesomeIcon icon={faPen} className="mr-2 h-3 w-3" />Change amount, then add to salary</DropdownMenuItem>
                <DropdownMenuItem onClick={() => open("skip", d)} className="text-red-600"><FontAwesomeIcon icon={faBan} className="mr-2 h-3 w-3" />Don&apos;t pay</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
        {waiting.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{who(p)}</span>{" "}
              <span className="text-muted-foreground">{Number(p.days)} {p.hr_leave_types?.name} from {p.year}, {p.payroll_run_id?"in approved payroll":"in the next salary"}{p.note ? ` (${p.note})` : ""}</span>
            </span>
            <span className="tabular-nums">{fmtINR(p.amount)}</span>
            <Button size="sm" variant="ghost" className="h-8 min-h-0" disabled={busy||!!p.payroll_run_id} onClick={() => call({ method: "DELETE" }, "Taken back", `?id=${p.id}`)}>Take back</Button>
          </li>
        ))}
      </ul>
      {settled.length > 0 && (
        <div className="border-t">
          <button type="button" onClick={() => setShowDone((v) => !v)} className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-muted-foreground hover:bg-muted/40">
            <span>Done: {settled.length} already paid or not paid</span>
            <FontAwesomeIcon icon={faChevronDown} className={"h-3 w-3 transition-transform " + (showDone ? "rotate-180" : "")} />
          </button>
          {showDone && (
            <ul className="divide-y border-t text-sm">
              {settled.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{who(p)}</span>{" "}
                    <span className="text-muted-foreground">{Number(p.days)} {p.hr_leave_types?.name} from {p.year}</span>
                    <span className={"ml-2 rounded-full px-1.5 py-px text-[10px] font-semibold " + (p.status === "paid_outside" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700")}>
                      {p.status === "paid_outside" ? "Already paid" : "Not paid"}
                    </span>
                    {p.note && <span className="block text-xs text-muted-foreground">{p.note}</span>}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{fmtINR(p.amount)}</span>
                  <Button size="sm" variant="ghost" className="h-8 min-h-0" disabled={busy} onClick={() => call({ method: "DELETE" }, "Undone", `?id=${p.id}`)}>
                    <FontAwesomeIcon icon={faRotateLeft} className="mr-1.5 h-3 w-3" />Undo
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Dialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{ask?.kind === "paid_outside" ? "Already paid?" : ask?.kind === "skip" ? "Don't pay this?" : "Change the amount"}</DialogTitle>
          </DialogHeader>
          {ask && (
            <div className="space-y-3 py-1 text-sm">
              <p className="text-muted-foreground">
                {ask.item.name}: {ask.item.days} {ask.item.leave}, {fmtINR(ask.item.amount)}.
                {ask.kind === "paid_outside" && " It won't be added to any salary."}
                {ask.kind === "skip" && " It won't be paid."}
              </p>
              {ask.kind === "amount" && (
                <div className="space-y-1.5"><Label>Amount to pay</Label><Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              )}
              <div className="space-y-1.5">
                <Label>{ask.kind === "paid_outside" ? "How or when was it paid? (optional)" : ask.kind === "skip" ? "Why isn't it paid?" : "Why is it different?"}</Label>
                <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={ask.kind === "paid_outside" ? "e.g. Paid by bank transfer in October" : ""} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsk(null)}>Cancel</Button>
            <Button onClick={confirm} disabled={busy} variant={ask?.kind === "skip" ? "destructive" : "default"}>
              {ask?.kind === "paid_outside" ? "Mark as paid" : ask?.kind === "skip" ? "Don't pay" : "Add to salary"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** "left on 30 Sep 2026" once the last day has passed, "leaving on ..." before it. */
function exitLabel(exit?: string | null) {
  if (!exit) return "leaving";
  const when = new Date(`${exit}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return `${exit < today ? "left on" : "leaving on"} ${when}`;
}
