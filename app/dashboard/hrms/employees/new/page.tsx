"use client";

import { IntakeQueue, Review, type Submission } from "@/components/hrms/intake";
import { STAGES, probationEnd, stageInfo } from "@/lib/hrms/stages";
import { DesignationSelect } from "@/components/hrms/designation-select";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, UserPlus } from "@/components/shared/fa-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";

interface Department { id: string; name: string; }
interface Manager { id: string; label: string; }

const EMPTY = {
  shift_id: "",
  full_name: "",
  email: "",
  phone: "",
  employee_code: "",
  designation: "",
  department_id: "",
  employment_type: "full_time",
  stage: "probation_full",
  date_of_joining: new Date().toISOString().split("T")[0],
  salary_ctc: "",
  salary_basic: "",
  probation_end_date: "",
  probation_salary_ctc: "",
  probation_salary_basic: "",
  status: "active",
  reporting_manager_id: "",
  work_location: "office",
  date_of_birth: "",
  gender: "",
  emergency_contact_name: "",
  emergency_contact_phone: "",
  emergency_contact_relation: "",
};

export default function NewEmployeePage() {
  const [manual, setManual] = useState(false);
  const [row, setRow] = useState<Submission | null>(null);
  const [shifts, setShifts] = useState<Department[]>([]);
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [managers, setManagers] = useState<Manager[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!manual && !row) return;
    async function load() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: profile } = await supabase.from("profiles").select("workspace_id").eq("user_id", user.id).single();
      if (!profile?.workspace_id) return;
      if (row) {
        const { data, error } = await supabase.from("hr_shifts").select("id, name").eq("workspace_id", profile.workspace_id).eq("status", "active");
        if (error) toast.error("Could not load shifts");
        setShifts(data ?? []);
      }
      const { data: depts } = await supabase.from("hr_departments").select("id, name").eq("workspace_id", profile.workspace_id).order("name");
      setDepartments(depts ?? []);
      const { data: emps } = await supabase.from("hr_employees").select("id, employee_code, full_name, profiles(full_name)")
        .eq("workspace_id", profile.workspace_id).eq("status", "active").order("employee_code");
      setManagers((emps ?? []).map((e) => {
        const p = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles) as { full_name?: string } | null;
        return { id: e.id, label: `${p?.full_name ?? e.full_name ?? "Unnamed"} (${e.employee_code})` };
      }));
    }
    load();
  }, [manual, row]);

  function set(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function submit() {
    if (!row && !form.full_name.trim()) { toast.error("Full name is required"); return; }
    if (!row && !form.email.trim()) { toast.error("Email is required to create the employee's login"); return; }
    if (!form.employee_code.trim()) { toast.error("Employee code is required"); return; }
    if (!form.designation.trim()) { toast.error("Designation is required"); return; }
    if (!form.date_of_joining) { toast.error("Date of joining is required"); return; }

    if (row && !confirm("Create this employee, login and onboarding checklist with the selected company details?")) return;
    setSaving(true);
    try {
      const res = await fetch(row ? "/api/hrms/intake" : "/api/hrms/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(row ? { action: "approve", id: row.id, job: form } : form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create employee");

      toast.success(row
        ? data.emailed ? "Employee added. A welcome email with the link to activate their account was sent." : "Employee added. The welcome email could not be sent: they can activate their account on the sign-in page."
        : "Employee added. They can activate their account on the sign-in page.");
      if (data.warning) toast.warning(data.warning);
      router.push(`/dashboard/hrms/employees/${data.id}`);
    } catch (e: unknown) {
      toast.error((e as Error).message ?? "Failed to create employee");
    } finally {
      setSaving(false);
    }
  }

  if (!row && !manual) return <IntakeQueue manual={() => setManual(true)} review={(r) => {
    setRow(r);
    // What the CEO entered on the invitation comes back filled in.
    const p = r.plan ?? {};
    const num = (v: unknown) => (Number(v) > 0 ? String(v) : "");
    setForm((f) => {
      const stage = stageInfo(p.stage) ? String(p.stage) : f.stage;
      const join = p.date_of_joining || f.date_of_joining;
      return {
        ...f,
        employee_code: f.employee_code || r.suggested_code || "",
        designation: p.designation || f.designation,
        date_of_joining: join,
        stage, employment_type: stageInfo(stage)?.employment_type ?? f.employment_type,
        probation_end_date: stageInfo(stage)?.in_probation ? (p.probation_end_date || probationEnd(join)) : "",
        salary_ctc: num(p.salary_ctc) || f.salary_ctc, salary_basic: num(p.salary_basic) || f.salary_basic,
        probation_salary_ctc: num(p.probation_salary_ctc) || f.probation_salary_ctc, probation_salary_basic: num(p.probation_salary_basic) || f.probation_salary_basic,
      };
    });
  }} />;

  return (
    <div className="max-w-3xl space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" asChild>
          <Link href="/dashboard/hrms/employees"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{row ? "Review and hire" : "Add New Employee"}</h1>
          <p className="text-sm text-gray-500 mt-0.5">{row ? "Verify the submission and complete employment details" : "Fill in the details to onboard a new team member"}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 divide-y divide-gray-100">

        {row ? <Review row={row} /> : (
        <div className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Personal Information</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>Full Name *</Label>
              <Input placeholder="Rahul Sharma" value={form.full_name} onChange={(e) => set("full_name", e.target.value)} />
            </div>
            <div>
              <Label>Email Address *</Label>
              <Input type="email" placeholder="rahul@company.com" value={form.email} onChange={(e) => set("email", e.target.value)} />
              <p className="text-xs text-gray-400 mt-1">A login account will be created and activated from the sign-in page</p>
            </div>
            <div>
              <Label>Phone</Label>
              <Input type="tel" placeholder="+91 98765 43210" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
            </div>
            <div>
              <Label>Date of Birth</Label>
              <Input type="date" value={form.date_of_birth} onChange={(e) => set("date_of_birth", e.target.value)} />
            </div>
            <div>
              <Label>Gender</Label>
              <Select value={form.gender || "none"} onValueChange={(v) => set("gender", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Prefer not to say</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        )}
        {row && <label className="grid gap-2 p-6 text-sm font-medium">Shift from joining date
          <select className="rounded-md border p-2" value={form.shift_id} onChange={e => set("shift_id", e.target.value)}>
            <option value="">Company default</option>
            {shifts.map(shift => <option key={shift.id} value={shift.id}>{shift.name}</option>)}
          </select>
        </label>}
        {/* Employment Details */}
        <div className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Employment Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>Employee Code *</Label>
              <Input placeholder="VV-098" value={form.employee_code} onChange={(e) => set("employee_code", e.target.value)} />
            </div>
            <div>
              <Label>Designation *</Label>
              <DesignationSelect value={form.designation} onChange={(v) => set("designation", v)} />
            </div>
            <div>
              <Label>Department</Label>
              <Select value={form.department_id || "none"} onValueChange={(v) => set("department_id", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No department</SelectItem>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select value={form.stage} onValueChange={(v) => setForm((f) => {
                const st = stageInfo(v);
                return { ...f, stage: v, employment_type: st?.employment_type ?? f.employment_type,
                  probation_end_date: st?.in_probation ? (f.probation_end_date || (f.date_of_joining ? probationEnd(f.date_of_joining) : "")) : "" };
              })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STAGES.map((st) => <SelectItem key={st.value} value={st.value}>{st.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1">Change it later from their profile with Change status</p>
            </div>
            <div>
              <Label>Reporting Manager</Label>
              <Select value={form.reporting_manager_id || "none"} onValueChange={(v) => set("reporting_manager_id", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Select manager" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No manager</SelectItem>
                  {managers.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Work Location</Label>
              <Select value={form.work_location} onValueChange={(v) => set("work_location", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="office">Office</SelectItem>
                  <SelectItem value="remote">Remote</SelectItem>
                  <SelectItem value="hybrid">Hybrid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Date of Joining *</Label>
              <Input type="date" value={form.date_of_joining} onChange={(e) => set("date_of_joining", e.target.value)} />
            </div>
            {stageInfo(form.stage)?.in_probation && <div>
              <Label>Probation ends</Label>
              <Input type="date" value={form.probation_end_date} onChange={(e) => set("probation_end_date", e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">Notice period is 7 days until then, 30 days after</p>
            </div>}
          </div>
        </div>

        {/* Compensation */}
        <div className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Compensation</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>Annual CTC in probation (₹)</Label>
              <Input type="number" placeholder="Empty = same as after probation" value={form.probation_salary_ctc} onChange={(e) => set("probation_salary_ctc", e.target.value)} />
            </div>
            <div>
              <Label>Annual Basic in probation (₹)</Label>
              <Input type="number" placeholder="Optional" value={form.probation_salary_basic} onChange={(e) => set("probation_salary_basic", e.target.value)} />
            </div>
            <div>
              <Label>Annual CTC after probation (₹)</Label>
              <Input type="number" placeholder="600000" value={form.salary_ctc} onChange={(e) => set("salary_ctc", e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">Payroll splits this into basic, HRA, special allowance and PF</p>
            </div>
            <div>
              <Label>Annual Basic after probation (₹)</Label>
              <Input type="number" placeholder="Optional — defaults to 50% of CTC" value={form.salary_basic} onChange={(e) => set("salary_basic", e.target.value)} />
            </div>
          </div>
        </div>

        {!row && (
        <div className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Emergency Contact</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label>Contact Name</Label>
              <Input placeholder="Sunita Sharma" value={form.emergency_contact_name} onChange={(e) => set("emergency_contact_name", e.target.value)} />
            </div>
            <div>
              <Label>Phone Number</Label>
              <Input type="tel" placeholder="+91 99999 00000" value={form.emergency_contact_phone} onChange={(e) => set("emergency_contact_phone", e.target.value)} />
            </div>
            <div>
              <Label>Relation</Label>
              <Input placeholder="Spouse, Parent, Sibling…" value={form.emergency_contact_relation} onChange={(e) => set("emergency_contact_relation", e.target.value)} />
            </div>
          </div>
        </div>)}

      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-3 pb-6">
        <Button variant="outline" disabled={saving} onClick={() => { setRow(null); setManual(false); setForm(EMPTY); }}>Cancel</Button>
        <Button onClick={submit} disabled={saving}>
          <UserPlus className="h-4 w-4 mr-2" />
          {saving ? "Adding…" : row ? "Approve & create employee" : "Add Employee"}
        </Button>
      </div>
    </div>
  );
}
