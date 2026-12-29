"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DesignationSelect } from "@/components/hrms/designation-select";
import { createClient } from "@/lib/supabase/client";
import { STAGES, probationEnd, stageInfo, stageOf } from "@/lib/hrms/stages";
import { HR_EMAIL_LABEL, noticeLengthDays, noticeWords, type HrEmailKind } from "@/lib/hrms/hr-emails";
import { previewEmail, showEmailPreview } from "@/components/hrms/intake";

export interface StatusEmployee {
  id: string; workspace_id?: string; status: string; employment_type: string; in_probation?: boolean | null; designation?: string | null;
  probation_end_date?: string | null; salary_ctc?: number | null; salary_basic?: number | null; probation_salary_ctc?: number | null;
  notice_period_days?: number | null; probation_notice_days?: number | null; reporting_manager_id?: string | null;
  personal_email?: string | null; work_email?: string | null;
}

type Choice = "confirm" | "stage" | "promotion" | "extend" | "notice" | "active";
const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const digits = (v: string) => v.replace(/[^\d]/g, "");
const inr = (n?: number | null) => (Number(n) > 0 ? "\u20b9" + Math.round(Number(n)).toLocaleString("en-IN") : "not set");
const box = "w-full rounded-md border px-3 py-2 text-sm";

/** "Change status" on the profile: one dialog for confirmation, promotion, notice and the rest, each with its email. */
export function StatusChange({ employee, open, onOpenChange, onDone }: {
  employee: StatusEmployee; open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void;
}) {
  const probation = !!employee.in_probation;
  const choices = useMemo(() => {
    const list: { v: Choice; label: string; sub: string }[] = [];
    if (probation) list.push({ v: "confirm", label: "Make permanent", sub: "Probation done: full salary and leave from the date you pick" });
    list.push({ v: "promotion", label: "Promotion or salary change", sub: "New designation, a hike, or both" });
    list.push({ v: "stage", label: "Change status", sub: "Intern, probation or permanent, full or part time" });
    if (probation) list.push({ v: "extend", label: "Extend probation", sub: "Probation goes on until a later date" });
    if (employee.status === "active") list.push({ v: "notice", label: "Put on notice", sub: "They resigned: notice period and last working day" });
    if (employee.status === "on_notice") list.push({ v: "active", label: "Withdraw notice", sub: "They are staying: back to active" });
    return list;
  }, [probation, employee.status]);

  const [choice, setChoice] = useState<Choice>(choices[0].v);
  const [f, setF] = useState<Record<string, string>>({});
  const [sendMail, setSendMail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [managers, setManagers] = useState<{ id: string; label: string }[]>([]);
  const [to, setTo] = useState<string[] | null>(null);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setChoice(choices[0].v);
    setSendMail(true);
    const days = probation ? Number(employee.probation_notice_days ?? 7) || 7 : noticeLengthDays(employee.notice_period_days) || 60;
    setF({
      effective_date: todayIST(), stage: stageOf(employee), new_designation: employee.designation ?? "",
      salary_ctc: "", probation_salary_ctc: "", reporting_manager_id: employee.reporting_manager_id ?? "",
      probation_end_date: employee.probation_end_date && employee.probation_end_date >= todayIST() ? employee.probation_end_date : addDays(todayIST(), 30),
      resignation_date: todayIST(), last_working_day: addDays(todayIST(), days), handover_to: "",
      notice_label: noticeWords(probation ? employee.probation_notice_days || 7 : employee.notice_period_days, probation),
    });
    setTo(null);
    fetch(`/api/hrms/emails?recipients=${employee.id}`, { cache: "no-store" }).then((r) => r.json()).then((d) => setTo(d.to ?? [])).catch(() => setTo([]));
    (async () => {
      const db = createClient();
      const { data } = await db.from("hr_employees").select("id, employee_code, full_name, profiles(full_name)").in("status", ["active", "on_notice"]).neq("id", employee.id).order("employee_code");
      setManagers((data ?? []).map((e) => {
        const p = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles) as { full_name?: string } | null;
        return { id: e.id, label: `${p?.full_name ?? e.full_name ?? "Unnamed"} (${e.employee_code})` };
      }));
    })();
  }, [open, choices, employee, probation]);

  const stageTo = stageInfo(f.stage);
  // Which email goes out with this change.
  const kind: HrEmailKind | null = choice === "confirm" ? "confirmation" : choice === "promotion" ? "promotion" : choice === "notice" ? "notice"
    : choice === "stage" && probation && stageTo && !stageTo.in_probation && stageTo.value.startsWith("permanent") ? "confirmation" : null;
  const noEmail = to !== null && to.length === 0;

  function payload() {
    if (choice === "confirm") return { action: "stage", stage: employee.employment_type === "part_time" ? "permanent_part" : "permanent_full", effective_date: f.effective_date, salary_ctc: f.salary_ctc };
    if (choice === "stage") return { action: "stage", stage: f.stage, effective_date: f.effective_date, salary_ctc: f.salary_ctc, probation_salary_ctc: f.probation_salary_ctc };
    if (choice === "promotion") return { action: "promotion", new_designation: f.new_designation, salary_ctc: f.salary_ctc, effective_date: f.effective_date, reporting_manager_id: f.reporting_manager_id };
    if (choice === "extend") return { action: "extend", probation_end_date: f.probation_end_date };
    if (choice === "notice") return { action: "notice", resignation_date: f.resignation_date, last_working_day: f.last_working_day, handover_to: f.handover_to, notice_label: f.notice_label };
    return { action: "active" };
  }
  /** The email with what is typed so far, before anything is saved. */
  function preview() {
    if (!kind) return;
    const ctc = Number(f.salary_ctc) || Number(employee.salary_ctc) || 0;
    const manager = managers.find((m) => m.id === f.reporting_manager_id)?.label.replace(/ \(.*\)$/, "");
    const data = kind === "notice"
      ? { resignation_date: f.resignation_date, notice_start: f.resignation_date, last_working_day: f.last_working_day, handover_to: f.handover_to, notice_label: f.notice_label }
      : kind === "promotion"
        ? { designation: employee.designation, new_designation: f.new_designation, effective_date: f.effective_date, annual_ctc: ctc, ...(manager ? { reporting_to: manager } : {}) }
        : { effective_date: f.effective_date, annual_ctc: ctc };
    previewEmail(kind, data, employee.id);
  }

  async function save() {
    setBusy(true);
    try {
      const r = await fetch(`/api/hrms/employees/${employee.id}/status`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload(), send_email: !!kind && sendMail && !noEmail }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not save");
      if (d.email?.status === "sent") toast.success(`Saved. ${HR_EMAIL_LABEL[d.email_kind as HrEmailKind]} email sent.`);
      else if (d.email) toast.error(`Saved, but the email was not sent (${d.email.error}). Send it again from the Emails tab.`);
      else toast.success("Saved");
      onOpenChange(false);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const salaryField = (label: string, hint?: string) => (
    <label className="space-y-1 text-sm block">
      <span className="font-medium">{label}</span>
      <input inputMode="numeric" className={box} placeholder={`Now ${inr(employee.salary_ctc)} a year`} value={f.salary_ctc ?? ""} onChange={(e) => set("salary_ctc", digits(e.target.value))} />
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
  const dateField = (k: string, label: string, hint?: string) => (
    <label className="space-y-1 text-sm block">
      <span className="font-medium">{label}</span>
      <input type="date" className={box} value={f[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto"
        onInteractOutside={(e) => { if (document.getElementById("vv-email-preview") || (e.target as HTMLElement | null)?.closest?.("#vv-email-preview")) e.preventDefault(); }}>
        <DialogHeader><DialogTitle>Change status</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-2">
            {choices.map((c) => (
              <button key={c.v} type="button" onClick={() => setChoice(c.v)}
                className={"text-left rounded-lg border px-3 py-2 " + (choice === c.v ? "border-indigo-500 bg-indigo-50" : "hover:bg-gray-50")}>
                <div className="text-sm font-medium">{c.label}</div>
                <div className="text-xs text-muted-foreground">{c.sub}</div>
              </button>
            ))}
          </div>

          {choice === "confirm" && <div className="space-y-3">
            {dateField("effective_date", "Permanent from", "Probation ends the day before. Payroll pays the full salary from this date.")}
            {salaryField("Annual CTC from then (\u20b9)", `Leave empty to keep ${inr(employee.salary_ctc)}${employee.probation_salary_ctc ? ` (probation pay was ${inr(employee.probation_salary_ctc)})` : ""}`)}
          </div>}

          {choice === "stage" && <div className="space-y-3">
            <label className="space-y-1 text-sm block">
              <span className="font-medium">New status</span>
              <select className={box} value={f.stage} onChange={(e) => set("stage", e.target.value)}>
                {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            {dateField("effective_date", "From")}
            {stageTo?.in_probation && !probation && <>
              <p className="text-xs text-muted-foreground">Probation runs until {probationEnd(f.effective_date || todayIST())} (3 months).</p>
              <label className="space-y-1 text-sm block">
                <span className="font-medium">Annual CTC in probation (&#8377;)</span>
                <input inputMode="numeric" className={box} placeholder="Empty = same as the salary" value={f.probation_salary_ctc ?? ""} onChange={(e) => set("probation_salary_ctc", digits(e.target.value))} />
              </label>
            </>}
            {salaryField("Annual CTC (\u20b9)", "Leave empty to keep the current salary")}
          </div>}

          {choice === "promotion" && <div className="space-y-3">
            <div className="space-y-1 text-sm">
              <span className="font-medium">New designation</span>
              <DesignationSelect value={f.new_designation ?? ""} onChange={(v) => set("new_designation", v)} />
              <span className="block text-xs text-muted-foreground">Now {employee.designation || "not set"}. Keep it for a salary change only.</span>
            </div>
            {salaryField("New annual CTC (\u20b9)", "Basic keeps the same share of CTC as now")}
            {dateField("effective_date", "Effective from")}
            <label className="space-y-1 text-sm block">
              <span className="font-medium">Reporting to</span>
              <select className={box} value={f.reporting_manager_id ?? ""} onChange={(e) => set("reporting_manager_id", e.target.value)}>
                <option value="">No manager</option>
                {managers.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
          </div>}

          {choice === "extend" && dateField("probation_end_date", "Probation now ends on", "You'll be reminded again when this date passes")}

          {choice === "notice" && <div className="space-y-3">
            {dateField("resignation_date", "Resignation date")}
            {dateField("last_working_day", "Last working day", `Notice period: ${f.notice_label || "not set"}`)}
            <label className="space-y-1 text-sm block">
              <span className="font-medium">Notice period (as written in the email)</span>
              <input className={box} value={f.notice_label ?? ""} onChange={(e) => set("notice_label", e.target.value)} />
            </label>
            <label className="space-y-1 text-sm block">
              <span className="font-medium">Handover to</span>
              <input className={box} placeholder="Who takes over their work" value={f.handover_to ?? ""} onChange={(e) => set("handover_to", e.target.value)} />
            </label>
          </div>}

          {choice === "active" && <p className="text-sm text-muted-foreground">Their resignation and last working day are cleared.</p>}

          {kind && <div className="rounded-lg border bg-gray-50 p-3 space-y-2">
            {noEmail ? (
              <p className="text-sm text-amber-800">No personal or work email on their profile, so the {HR_EMAIL_LABEL[kind].toLowerCase()} letter can&apos;t be sent. Save, then add an email with Edit and send it from the Emails tab.</p>
            ) : (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={sendMail} onChange={(e) => setSendMail(e.target.checked)} />
                <span>Email the {HR_EMAIL_LABEL[kind].toLowerCase()} letter{to?.length ? <> to <b>{to.join(" and ")}</b></> : ""}</span>
              </label>
            )}
            <Button type="button" variant="outline" size="sm" onClick={preview}>Preview email</Button>
          </div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy} onClick={save}>{busy ? "Saving..." : kind && sendMail && !noEmail ? "Save and send email" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface EmailRow { id: string; kind: HrEmailKind; to_emails: string[]; subject: string; status: string; error: string | null; sent_at: string | null; created_at: string }
const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Every HR email sent to someone: whether it went, a preview, and Send again. */
export function EmployeeEmails({ employeeId, refreshKey }: { employeeId: string; refreshKey?: number }) {
  const [rows, setRows] = useState<EmailRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function load() {
    const r = await fetch(`/api/hrms/emails?employee_id=${employeeId}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) setError(d.error ?? "Could not load"); else { setRows(d.items); setError(""); }
  }
  useEffect(() => { void load(); }, [employeeId, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  async function resend(id: string) {
    setBusy(id);
    try {
      const r = await fetch("/api/hrms/emails", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resend", id }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      toast.success("Email sent again");
    } catch (e) { toast.error((e as Error).message); }
    setBusy(null);
    void load();
  }
  return (
    <section className="rounded-xl border bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Emails</h3>
          <p className="text-xs text-muted-foreground">Letters sent on joining and on every status change, to their personal and work email</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {(["welcome", "confirmation", "notice", "promotion"] as HrEmailKind[]).map((k) => (
            <Button key={k} variant="ghost" size="sm" onClick={() => previewEmail(k, {}, employeeId)}>Preview {HR_EMAIL_LABEL[k].split(" ")[0].toLowerCase()}</Button>
          ))}
        </div>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {rows && !rows.length && <p className="text-sm text-muted-foreground">No emails sent yet.</p>}
      <div className="divide-y">
        {rows?.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <b>{HR_EMAIL_LABEL[m.kind]}</b>
                {m.status === "sent"
                  ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Sent</span>
                  : <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">Not sent</span>}
              </div>
              <p className="text-xs text-muted-foreground break-all">
                {m.status === "sent" && m.sent_at ? `${when(m.sent_at)} to ${m.to_emails.join(", ")}` : `${when(m.created_at)}${m.error ? ` · ${m.error}` : ""}`}
              </p>
            </div>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" onClick={() => void showEmailPreview(`/api/hrms/emails?preview=1&id=${m.id}`)}>Preview</Button>
              <Button size="sm" variant={m.status === "sent" ? "ghost" : "default"} disabled={busy === m.id} onClick={() => resend(m.id)}>{busy === m.id ? "Sending..." : "Send again"}</Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const STAGE_COLORS: Record<string, string> = {
  intern: "bg-sky-100 text-sky-800", probation_full: "bg-amber-100 text-amber-800", probation_part: "bg-amber-100 text-amber-800",
  permanent_full: "bg-indigo-100 text-indigo-800", permanent_part: "bg-indigo-100 text-indigo-800",
  contract: "bg-gray-100 text-gray-700", freelancer: "bg-gray-100 text-gray-700",
};
/** Whether probation is over but nobody has confirmed them yet. */
export const probationOverdue = (e: { in_probation?: boolean | null; probation_end_date?: string | null; status?: string }) =>
  !!e.in_probation && !!e.probation_end_date && e.status === "active" && e.probation_end_date < todayIST();

/** "Permanent - Full time" etc., with a red "Probation ended" when it is waiting for a decision. */
export function StageBadge({ e, className = "" }: { e: { employment_type: string; in_probation?: boolean | null; probation_end_date?: string | null; status?: string }; className?: string }) {
  const st = stageOf(e);
  const end = e.in_probation && e.probation_end_date ? new Date(e.probation_end_date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : null;
  return (
    <span className={"inline-flex flex-wrap items-center gap-1 " + className}>
      <span className={"px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap " + (STAGE_COLORS[st] ?? "bg-gray-100 text-gray-700")}>{stageInfo(st)?.label ?? st}</span>
      {probationOverdue(e)
        ? <span className="px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap bg-red-100 text-red-700" title={`Probation ended ${end}: confirm or extend`}>Probation ended</span>
        : end && e.status === "active" ? <span className="text-xs text-muted-foreground whitespace-nowrap">until {end}</span> : null}
    </span>
  );
}
