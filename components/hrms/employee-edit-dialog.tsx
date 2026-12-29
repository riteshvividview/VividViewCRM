"use client";

import { NO_TIMINGS } from "@/lib/hrms/people";
import { useEffect, useState } from "react";
import { Loader2 } from "@/components/shared/fa-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useHrOptions, type Option } from "./use-hr-options";
import { DesignationSelect } from "./designation-select";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Employee = Record<string, any>;

type FieldType = "text" | "number" | "date" | "email" | "tel" | "textarea" | "select" | "department" | "employee" | "designation" | "heading";
interface Field { name: string; label: string; type?: FieldType; options?: Option[]; wide?: boolean; hint?: string }

const opt = (...vals: string[]) => vals.map((v) => ({ value: v, label: v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }));

const SECTIONS: { title: string; fields: Field[] }[] = [
  {
    // Everything the CEO sets. The other tabs come from the employee's onboarding form.
    title: "Job & pay",
    fields: [
      { name: "_job", label: "Role", type: "heading" },
      { name: "employee_code", label: "Employee code" },
      { name: "attendance_number", label: "Scanner ID (on the fingerprint scanner)" },
      { name: "designation", label: "Designation", type: "designation" },
      { name: "department_id", label: "Department", type: "department" },
      { name: "reporting_manager_id", label: "Reporting manager", type: "employee" },
      { name: "employment_type", label: "Employment type", type: "select", options: opt("full_time", "part_time", "contract", "intern", "freelancer"), hint: "To confirm, promote or move someone between intern, probation and permanent, use Change status on their profile: it also sends the email" },
      { name: "time_type", label: "Timings", type: "select", options: [...opt("full_time", "part_time"), { value: NO_TIMINGS, label: "No timings: full salary without clocking in" }] },
      { name: "work_location", label: "Work location", type: "select", options: opt("office", "remote", "hybrid") },
      { name: "location_exempt", label: "Location checks", type: "select", options: [{ value: "false", label: "Checked during working hours (when switched on)" }, { value: "true", label: "Never checked" }] },
      { name: "date_of_joining", label: "Date of joining", type: "date" },
      { name: "probation_end_date", label: "Probation ends", type: "date" },
      { name: "_notice", label: "Notice period", type: "heading" },
      { name: "probation_notice_days", label: "During probation (days)", type: "number", hint: "Usually 7" },
      { name: "notice_period_days", label: "After probation (days)", type: "number", hint: "Usually 30" },
      { name: "_pay", label: "Salary after probation (annual ₹)", type: "heading" },
      { name: "salary_ctc", label: "CTC", type: "number" },
      { name: "salary_basic", label: "Basic", type: "number" },
      { name: "_ppay", label: "Salary during probation (annual ₹)", type: "heading" },
      { name: "probation_salary_ctc", label: "CTC in probation", type: "number", hint: "Leave empty if the same as above" },
      { name: "probation_salary_basic", label: "Basic in probation", type: "number" },
      { name: "wfh_cut_percent", label: "Work from home pay cut % (empty = company setting, 0 = no cut)", type: "number", wide: true },
    ],
  },
  {
    title: "Personal",
    fields: [
      { name: "date_of_birth", label: "Date of birth", type: "date" },
      { name: "gender", label: "Gender", type: "select", options: opt("male", "female", "other") },
      { name: "phone", label: "Phone", type: "tel" },
      { name: "personal_email", label: "Personal email", type: "email" },
      { name: "blood_group", label: "Blood group", type: "select", options: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((v) => ({ value: v, label: v })) },
      { name: "marital_status", label: "Marital status", type: "select", options: opt("single", "married", "divorced", "widowed") },
      { name: "current_address", label: "Current address", type: "textarea", wide: true },
      { name: "permanent_address", label: "Permanent address", type: "textarea", wide: true },
    ],
  },
  {
    title: "Statutory & bank",
    fields: [
      { name: "pan_number", label: "PAN" },
      { name: "aadhaar_number", label: "Aadhaar" },
      { name: "uan_number", label: "UAN" },
      { name: "bank_name", label: "Bank name" },
      { name: "bank_ifsc", label: "IFSC" },
      { name: "bank_account_number", label: "Account number" },
    ],
  },
  {
    title: "Emergency contact",
    fields: [
      { name: "emergency_contact_name", label: "Name" },
      { name: "emergency_contact_phone", label: "Phone", type: "tel" },
      { name: "emergency_contact_relation", label: "Relation" },
    ],
  },
];

const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields).filter((f) => f.type !== "heading");
const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring";

interface Props {
  employee: Employee | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (employee: Employee) => void;
}

export function EmployeeEditDialog({ employee, open, onOpenChange, onSaved }: Props) {
  const [form, setForm] = useState<Employee>({});
  const [section, setSection] = useState(SECTIONS[0].title);
  const [saving, setSaving] = useState(false);
  const { employees, departments } = useHrOptions({ employees: open, departments: open });

  useEffect(() => {
    if (!open || !employee) return;
    const initial: Employee = {};
    for (const f of ALL_FIELDS) { const v = employee[f.name]; initial[f.name] = typeof v === "boolean" ? String(v) : v ?? ""; }
    setForm(initial);
    setSection(SECTIONS[0].title);
  }, [open, employee]);

  async function save() {
    if (!employee) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/hrms/employees/${employee.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save");
      toast.success("Employee updated");
      onSaved(json.employee);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function input(f: Field) {
    const value = form[f.name] ?? "";
    const set = (v: string) => setForm((s) => ({ ...s, [f.name]: v }));
    if (f.type === "designation") return <DesignationSelect value={value} onChange={set} />;
    if (f.type === "textarea") return <Textarea rows={2} value={value} onChange={(e) => set(e.target.value)} />;
    if (f.type === "select" || f.type === "department" || f.type === "employee") {
      const options = f.type === "department" ? departments
        : f.type === "employee" ? employees.filter((o) => o.value !== employee?.id)
        : f.options ?? [];
      return (
        <select className={selectClass} value={value} onChange={(e) => set(e.target.value)}>
          <option value="">—</option>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    }
    return <Input type={f.type ?? "text"} value={value} onChange={(e) => set(e.target.value)} />;
  }

  // Which notice period applies today, from the joining and probation dates.
  function noticeNow() {
    const end = form.probation_end_date, today = new Date().toISOString().slice(0, 10);
    const inProbation = !!end && today <= end;
    const days = inProbation ? form.probation_notice_days || 7 : form.notice_period_days || 30;
    const nice = end ? new Date(end + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
    return inProbation ? `Today: ${days} days, in probation until ${nice}. Changes to ${form.notice_period_days || 30} days after that.`
      : `Today: ${days} days${end ? `, probation ended ${nice}` : ""}.`;
  }

  const current = SECTIONS.find((s) => s.title === section)!;

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Edit employee</DialogTitle></DialogHeader>
        <div className="flex gap-1 border-b -mx-1 px-1 overflow-x-auto">
          {SECTIONS.map((s) => (
            <button key={s.title} onClick={() => setSection(s.title)}
              className={cn("px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors",
                section === s.title ? "border-foreground text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {s.title}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
          {current.fields.map((f) => f.type === "heading" ? (
            <div key={f.name} className="sm:col-span-2 pt-2 first:pt-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground">{f.label}</p>
              {f.name === "_notice" && <p className="text-xs text-muted-foreground mt-0.5">{noticeNow()}</p>}
            </div>
          ) : (
            <div key={f.name} className={cn("grid gap-1.5", f.wide && "sm:col-span-2")}>
              <Label className="text-xs text-muted-foreground font-normal">{f.label}</Label>
              {input(f)}
              {f.hint && <p className="text-[11px] text-muted-foreground">{f.hint}</p>}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Save changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
