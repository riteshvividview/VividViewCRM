"use client";
import { noticeDays } from "@/lib/hrms/notice";
import { AttendanceLog } from "@/components/hrms/attendance-log";
import { DepartureDialog } from "@/components/hrms/departure-dialog";

import { hasNoTimings } from "@/lib/hrms/people";
import { useEffect, useState } from "react";
import { EmployeeActivity } from "./employee-activity";
import { EmployeeRecords } from "./employee-records";
import { profileLink } from "./employee-scope";
import { LeavePayouts } from "./leave-payouts";
import { PayslipView } from "./payslip-view";
import { ProfileLeaveActions } from "./profile-leave-actions";
import { EditMyDetails } from "./edit-my-details";
import { EmploymentActions } from "./employment-actions";
import { StatusChange, EmployeeEmails, StageBadge } from "./status-change";
import { stageInfo, stageOf } from "@/lib/hrms/stages";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, Mail, Phone, MapPin, Calendar, Briefcase,
  Building2, Edit2, CheckCircle2, XCircle, AlertCircle,
  Clock, IndianRupee, FileText, User, Trash2, KeyRound, AlertTriangle,
} from "@/components/shared/fa-icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { EmployeeLeavePolicyTab } from "@/components/hrms/employee-leave-policy-tab";
import { EmployeeBackgroundTab } from "@/components/hrms/employee-background-tab";
import { REAL_LEAVE } from "@/lib/hrms/leave-rules";
import { EmployeeDocumentsTab } from "@/components/hrms/employee-documents-tab";
import { EmployeeEditDialog } from "@/components/hrms/employee-edit-dialog";
import { FillMyDetails } from "@/components/hrms/fill-my-details";
import type { UserRole } from "@/types";

// ── Types ─────────────────────────────────────────────────────────────────────

interface EmployeeDetail {
  full_name?: string | null;
  id: string;
  employee_code: string;
  designation: string;
  employment_type: string;
  in_probation?: boolean | null;
  work_email?: string | null;
  time_type?: string | null;
  status: string;
  date_of_joining: string;
  user_id: string | null;
  date_of_exit: string | null;
  probation_end_date: string | null;
  work_location: string;
  salary_ctc: number;
  salary_basic: number;
  wfh_cut_percent?: number | null;
  bank_name: string | null;
  bank_ifsc: string | null;
  bank_account_number: string | null;
  uan_number: string | null;
  pan_number: string | null;
  aadhaar_number: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  emergency_contact_relation: string | null;
  reporting_manager_id: string | null;
  date_of_birth: string | null;
  gender: string | null;
  phone: string | null;
  personal_email: string | null;
  work_email_shown?: string | null;
  blood_group: string | null;
  marital_status: string | null;
  current_address: string | null;
  permanent_address: string | null;
  notice_period_days: number | null;
  probation_notice_days?: number | null;
  manager: { id: string; employee_code: string; profiles: { full_name: string } | null } | null;
  hr_departments: { id: string; name: string } | null;
  profiles: { full_name: string; avatar_url: string | null } | null;
}

interface AttendanceRecord {
  id: string;
  date: string;
  status: string;
  check_in: string | null;
  check_out: string | null;
  work_minutes: number;
}

interface LeaveBalance {
  leave_type_id: string; name: string; code: string; is_paid: boolean;
  earned: number; carried: number; used: number; pending: number; available: number;
}

interface LeaveApplication {
  id: string;
  from_date: string;
  to_date: string;
  days_count: number;
  status: string;
  reason: string | null;
  leave_type_id: string;
  is_half_day: boolean | null;
  half_day_session: string | null;
  hr_leave_types: { name: string; code: string } | null;
}

interface Payslip {
  payroll_run_id?:string;
  id: string;
  month: number;
  year: number;
  gross_salary: number;
  net_salary: number;
  total_deductions: number;
  status: string;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  active:     "bg-green-100 text-green-700",
  on_notice:  "bg-yellow-100 text-yellow-700",
  inactive:   "bg-gray-100 text-gray-600",
  terminated: "bg-red-100 text-red-700",
};

const TYPE_LABELS: Record<string, string> = {
  full_time: "Full-time", part_time: "Part-time",
  contract: "Contract", intern: "Intern", freelancer: "Freelancer",
};

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];


// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(ts: string | null) {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtINR(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

function mins(m: number) {
  if (!m) return "—";
  return `${Math.floor(m / 60)}h ${m % 60 > 0 ? `${m % 60}m` : ""}`.trim();
}

function initials(name: string) {
  return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

function mask(v: string | null) {
  if (!v) return "—";
  if (v.length <= 4) return v;
  return "•".repeat(v.length - 4) + v.slice(-4);
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function EmployeeDetail({ id }: { id: string }) {
  const openTab = useSearchParams().get("tab");
  const router = useRouter();

  const [employee, setEmployee] = useState<EmployeeDetail | null>(null);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [leaveApplications, setLeaveApplications] = useState<LeaveApplication[]>([]);
  const [selectedSlip,setSelectedSlip]=useState<Payslip|null>(null);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewerRole, setViewerRole] = useState<UserRole>("employee");
  const [viewerWorkspaceId, setViewerWorkspaceId] = useState<string>("");
  const [attMonth, setAttMonth] = useState(() => {
    const now = new Date();
    return { month: now.getMonth() + 1, year: now.getFullYear() };
  });
  const [deleteOpen, setDeleteOpen] = useState(false);

  const [loginOpen, setLoginOpen] = useState(false);
  const [creatingLogin, setCreatingLogin] = useState(false);
  const [loginForm, setLoginForm] = useState({ full_name: "", email: "" });
  const [editOpen, setEditOpen] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [canFill, setCanFill] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [mailKey, setMailKey] = useState(0);
  const askStatus = useSearchParams().get("status");
  // From the "probation has ended" notification: open the decision straight away.
  useEffect(() => {
    if (askStatus && canEdit && viewerRole === "super_admin" && employee && ["active", "on_notice"].includes(employee.status)) setStatusOpen(true);
  }, [askStatus, canEdit, viewerRole, employee?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function load() {
    setLoading(true);
    const supabase = createClient();

    // Identify the viewer's role and workspace for policy tab
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data: vp } = await supabase
        .from("profiles")
        .select("role, workspace_id")
        .eq("user_id", user.id)
        .single();
      if (vp) {
        setViewerRole((vp.role as UserRole) ?? "employee");
        setViewerWorkspaceId(vp.workspace_id ?? "");
      }
    }
    const [empRes, leaveBalRes, leaveAppRes, payslipRes] = await Promise.all([
      fetch(`/api/hrms/employees/${id}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/hrms/leaves/balances?employee_id=${id}`).then((r) => r.json()).catch(() => ({})),
      supabase.from("hr_leave_applications")
        .select("id, from_date, to_date, days_count, status, reason, leave_type_id, is_half_day, half_day_session, hr_leave_types(name, code)")
        .eq("employee_id", id)
        .or(REAL_LEAVE)
        .order("created_at", { ascending: false })
        .limit(10),
      fetch(`/api/hrms/payroll/payslips?employee_id=${id}`).then(async r=>{
        if (!r.ok) {toast.error("Could not load payslips");return {data:[]};}
        return {data:(await r.json()).payslips};
      }).catch(()=>({data:[]})),
    ]);

    setEmployee((empRes.employee ?? null) as EmployeeDetail | null);
    setCanEdit(!!empRes.canEdit);
    setCanFill(!!empRes.canFill);
    setLeaveBalances((leaveBalRes.balances ?? []) as LeaveBalance[]);
    setLeaveApplications((leaveAppRes.data ?? []) as unknown as LeaveApplication[]);
    setPayslips((payslipRes.data ?? []) as Payslip[]);
    setLoading(false);
  }

  async function refreshBalances() {
    try {
      const response=await fetch("/api/hrms/leaves/balances?employee_id="+encodeURIComponent(id));
      if(!response.ok) throw new Error();
      setLeaveBalances((await response.json()).balances ?? []);
    } catch { toast.error("Could not refresh leave balances"); }
  }

  // Load employee profile
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);


  async function handleCreateLogin() {
    if (!loginForm.full_name.trim()) { toast.error("Full name is required"); return; }
    if (!loginForm.email.trim()) { toast.error("Email is required"); return; }

    setCreatingLogin(true);
    try {
      const res = await fetch(`/api/hrms/employees/${id}/create-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create login");

      toast.success("Login created. They can activate it from the sign-in page.");
      setLoginOpen(false);
      setLoginForm({ full_name: "", email: "" });
      await load();
    } catch (e: unknown) {
      toast.error((e as Error).message ?? "Failed to create login");
    } finally {
      setCreatingLogin(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
        <div className="h-96 bg-gray-100 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="text-center py-20">
        <p className="text-gray-400 mb-4">Employee not found</p>
        <Button variant="outline" asChild><Link href="/dashboard/hrms/employees"><ArrowLeft className="h-4 w-4 mr-2" />Back</Link></Button>
      </div>
    );
  }

  const isCeo = canEdit && viewerRole === "super_admin";
  const validTabs=["attendance","leaves","payroll","policy","background","documents",...(canEdit?["records","exit","history"]:[]),...(isCeo?["emails"]:[])];
  const currentTab=openTab && validTabs.includes(openTab) ? openTab : "overview";
  const fullName = employee.profiles?.full_name ?? employee.full_name ?? "Unknown";

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Back + header */}
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" asChild>
          <Link href={canEdit ? "/dashboard/hrms/employees" : "/dashboard/hrms"}><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <h1 className="text-xl font-semibold">{canEdit ? "Employee Profile" : "My HR Profile"}</h1>
      </div>

      {/* Profile card */}
      <div className="bg-white rounded-xl border border-gray-100 p-6">
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-5 items-start">
          <Avatar className="h-12 w-12 sm:h-20 sm:w-20 text-lg shrink-0">
            <AvatarImage src={employee.profiles?.avatar_url ?? undefined} />
            <AvatarFallback className="bg-indigo-100 text-indigo-700 text-xl font-bold">
              {initials(fullName)}
            </AvatarFallback>
          </Avatar>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-2xl font-bold text-gray-900">{fullName}</h2>
                <p className="text-gray-500 mt-0.5">{employee.designation}</p>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-medium capitalize", STATUS_STYLES[employee.status] ?? "bg-gray-100 text-gray-600")}>
                    {employee.status.replace("_", " ")}
                  </span>
                  <StageBadge e={employee} />
                  <span className="text-xs text-gray-400 font-mono">{employee.employee_code}</span>
                  {employee.work_email_shown && (
                    <a href={`mailto:${employee.work_email_shown}`} title="Work email" className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 hover:bg-sky-100">
                      <Mail className="h-3 w-3 shrink-0" /><span className="truncate">{employee.work_email_shown}</span>
                    </a>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canEdit && !employee.profiles && (
                  <Button size="sm" className="bg-purple-700 hover:bg-purple-800 text-white" onClick={() => setLoginOpen(true)}>
                    <KeyRound className="h-3.5 w-3.5 mr-1.5" />Create Login
                  </Button>
                )}
                {isCeo && ["active","on_notice"].includes(employee.status) && (
                  <Button size="sm" onClick={() => setStatusOpen(true)}>Change status</Button>
                )}
                {canEdit && <>
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                  <Edit2 className="h-3.5 w-3.5 mr-1.5" />Edit
                </Button>
                {["terminated","inactive","on_notice"].includes(employee.status) ?
                  <Button variant="outline" size="sm" asChild><Link href={profileLink(id,"exit")}>{employee.status==="terminated"?"Revive or rehire":employee.status==="inactive"?"Reactivate":"Manage exit"}</Link></Button>
                  : <Button variant="outline" size="sm" className="text-red-600 hover:text-red-600 border-red-200 hover:bg-red-50" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" />Mark as left
                </Button>}
                </>}
              </div>
            </div>

            {!employee.profiles && employee.status !== "terminated" && (
              <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  No login account is linked to this employee, so they can&apos;t sign in.
                  Click <span className="font-medium">Create Login</span> to set up their account and email them credentials.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 pt-4 border-t border-gray-50">
              <div className="flex items-center gap-2 text-sm text-gray-600">
                <Building2 className="h-4 w-4 text-gray-400 shrink-0" />
                <span>{employee.hr_departments?.name ?? "—"}</span>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-600">
                <MapPin className="h-4 w-4 text-gray-400 shrink-0" />
                <span className="capitalize">{employee.work_location}</span>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-600">
                <Calendar className="h-4 w-4 text-gray-400 shrink-0" />
                <span>Joined {fmtDate(employee.date_of_joining)}</span>
              </div>
              {employee.date_of_exit && (
                <div className="flex items-center gap-2 text-sm text-red-500">
                  <Calendar className="h-4 w-4 shrink-0" />
                  <span>Exit {fmtDate(employee.date_of_exit)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {isCeo && <StatusChange employee={employee} open={statusOpen} onOpenChange={setStatusOpen} onDone={() => { void load(); setMailKey((k) => k + 1); }} />}
      {isCeo && employee.in_probation && employee.status === "active" && employee.probation_end_date && employee.probation_end_date < new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span><b>Probation ended on {fmtDate(employee.probation_end_date)}.</b> Do you want to make {fullName.split(" ")[0]} permanent?</span>
          <Button size="sm" onClick={() => setStatusOpen(true)}>Decide now</Button>
        </div>
      )}

      {canFill && <FillMyDetails id={id} employee={employee as unknown as Record<string, unknown>} onSaved={load} />}

      {/* Tabs */}
      <Tabs value={currentTab} onValueChange={tab=>{
        const url=new URL(window.location.href);
        url.searchParams.set("tab",tab);
        url.searchParams.delete("section");
        window.history.pushState(null,"",url);
        if(tab==="leaves") void refreshBalances();
      }}>
        <TabsList className="bg-white border border-gray-100 flex-wrap h-auto gap-1 max-w-full">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="leaves">Leaves</TabsTrigger>
          <TabsTrigger value="payroll">Payroll</TabsTrigger>
          <TabsTrigger value="policy">Leave Policy</TabsTrigger>
          <TabsTrigger value="background">Background</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          {canEdit && <TabsTrigger value="records">Records</TabsTrigger>}
          {canEdit && <TabsTrigger value="history">Activity</TabsTrigger>}
          {canEdit && <TabsTrigger value="exit">Employment &amp; exit</TabsTrigger>}
          {isCeo && <TabsTrigger value="emails">Emails</TabsTrigger>}
        </TabsList>
        {canEdit && <TabsContent value="records" className="mt-4"><EmployeeRecords id={id} name={fullName} refreshBalances={refreshBalances}/></TabsContent>}
        {canEdit && <TabsContent value="history" className="mt-4"><EmployeeActivity id={id}/></TabsContent>}
        {isCeo && <TabsContent value="emails" className="mt-4"><EmployeeEmails employeeId={id} refreshKey={mailKey} /></TabsContent>}
        {canEdit && <TabsContent value="exit"><EmploymentActions employee={employee} reload={load} /></TabsContent>}

        {/* ── OVERVIEW ──────────────────────────────────────────────────────── */}
        <TabsContent value="overview" className="mt-4 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* Employment info */}
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-indigo-500" />Employment Details
              </h3>
              <dl className="space-y-3">
                {[
                  ["Employee Code", employee.employee_code],
                  ["Designation", employee.designation],
                  ["Department", employee.hr_departments?.name ?? "—"],
                  ["Reporting Manager", employee.manager?.profiles?.full_name ?? employee.manager?.employee_code ?? "—"],
                  ["Employment Type", stageInfo(stageOf(employee))?.label ?? TYPE_LABELS[employee.employment_type] ?? employee.employment_type],
                  ...(hasNoTimings(employee) ? [["Timings", "No timings, full salary"]] : []),
                  ["Work Location", employee.work_location],
                  ["Date of Joining", fmtDate(employee.date_of_joining)],
                  ["Probation End", fmtDate(employee.probation_end_date)],
                  ["Notice Period", `${noticeDays(employee).days} days${noticeDays(employee).inProbation ? " (in probation)" : ""}`],
                  ["Status", employee.status.replace("_", " ")],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between text-sm">
                    <dt className="text-gray-500">{label}</dt>
                    <dd className="font-medium text-gray-900 capitalize">{canEdit && label==="Reporting Manager" && employee.manager?.id
                    ? <Link className="text-purple-700 hover:underline" href={"/dashboard/hrms/employees/"+employee.manager.id}>{value}</Link>
                    : canEdit && label==="Department" && employee.hr_departments?.id
                    ? <Link className="text-purple-700 hover:underline" href={"/dashboard/hrms/departments/"+employee.hr_departments.id}>{value}</Link>
                    : value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Compensation & compliance */}
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                <IndianRupee className="h-4 w-4 text-indigo-500" />Compensation & Compliance
              </h3>
              <dl className="space-y-3">
                {[
                  ["CTC (Annual)", employee.salary_ctc ? fmtINR(Number(employee.salary_ctc)) : "—"],
                  ["Basic (Annual)", employee.salary_basic ? fmtINR(Number(employee.salary_basic)) : "—"],
                  ["Work from home pay cut", employee.wfh_cut_percent == null ? "Company setting" : Number(employee.wfh_cut_percent) === 0 ? "No cut" : `${Number(employee.wfh_cut_percent)}%`],
                  ["Monthly Gross", employee.salary_ctc ? fmtINR(Number(employee.salary_ctc) / 12) : "—"],
                  ["UAN Number", employee.uan_number ?? "—"],
                  ["PAN Number", employee.pan_number ?? "—"],
                  ["Aadhaar Number", mask(employee.aadhaar_number)],
                  ["Bank Name", employee.bank_name ?? "—"],
                  ["IFSC Code", employee.bank_ifsc ?? "—"],
                  ["Bank Account No.", mask(employee.bank_account_number)],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between text-sm">
                    <dt className="text-gray-500">{label}</dt>
                    <dd className="font-medium text-gray-900">{value as string}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Personal */}
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-gray-900 flex items-center gap-2">
                  <User className="h-4 w-4 text-indigo-500" />Personal Details
                </h3>
                {canFill && <EditMyDetails id={id} employee={employee as unknown as Record<string, unknown>} onSaved={load} />}
              </div>
              <dl className="space-y-3">
                {[
                  ["Date of Birth", fmtDate(employee.date_of_birth)],
                  ["Gender", employee.gender ?? "—"],
                  ["Phone", employee.phone ?? "—"],
                  ["Personal Email", employee.personal_email ?? "—"],
                  ["Blood Group", employee.blood_group ?? "—"],
                  ["Marital Status", employee.marital_status ?? "—"],
                  ["Current Address", employee.current_address ?? "—"],
                  ["Permanent Address", employee.permanent_address ?? "—"],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 text-sm">
                    <dt className="text-gray-500 shrink-0">{label}</dt>
                    <dd className={cn("font-medium text-gray-900 text-right break-words min-w-0", ["Gender", "Marital Status"].includes(label as string) && "capitalize")}>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Emergency contact */}
            {(employee.emergency_contact_name || employee.emergency_contact_phone || employee.emergency_contact_relation) && (
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                  <User className="h-4 w-4 text-indigo-500" />Emergency Contact
                </h3>
                <dl className="space-y-3">
                  <div className="flex justify-between text-sm">
                    <dt className="text-gray-500">Name</dt>
                    <dd className="font-medium text-gray-900">{employee.emergency_contact_name ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between text-sm">
                    <dt className="text-gray-500">Phone</dt>
                    <dd className="font-medium text-gray-900">{employee.emergency_contact_phone ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between text-sm">
                    <dt className="text-gray-500">Relation</dt>
                    <dd className="font-medium text-gray-900">{employee.emergency_contact_relation ?? "—"}</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </TabsContent>

        {/* ── ATTENDANCE ────────────────────────────────────────────────────── */}
        <TabsContent value="attendance" className="mt-4 space-y-4">
          {canEdit && <div className="flex gap-2 flex-wrap">
            <Button asChild variant="outline" size="sm"><Link href={`/dashboard/hrms/attendance?tab=calendar&employee_id=${id}&year=${attMonth.year}&month=${attMonth.month}`}>Open calendar</Link></Button>
            <Button asChild variant="outline" size="sm"><Link href={"/dashboard/hrms/attendance?tab=corrections&employee_id="+id}>Review corrections</Link></Button>
            <Button asChild variant="outline" size="sm"><Link href={profileLink(id,"wfh")}>Work from home</Link></Button>
          </div>}
          <AttendanceLog employeeId={id} canEdit={canEdit} />
        </TabsContent>

        {/* ── LEAVES ────────────────────────────────────────────────────────── */}
        <TabsContent value="leaves" className="mt-4 space-y-5">
          {canEdit && <LeavePayouts employeeId={id} onChange={refreshBalances}/>}
          {canEdit && <div className="flex gap-2 flex-wrap">
            {["active","on_notice"].includes(employee.status) && <Button asChild size="sm"><Link href={"/dashboard/hrms/leaves/apply?employee_id="+id}>Apply for employee</Link></Button>}
            <Button asChild variant="outline" size="sm"><Link href={profileLink(id,"policy")}>Leave policy</Link></Button>
            <Button asChild variant="outline" size="sm"><Link href={profileLink(id,"wfh")}>Work from home</Link></Button>
          </div>}
          {/* Balance cards */}
          {leaveBalances.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {leaveBalances.map((b) => {
                const { used, pending } = b;
                const total = b.earned + b.carried;
                const available = Math.max(0, b.available);
                return (
                  <div key={b.leave_type_id} className="bg-white rounded-xl border border-gray-100 p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                        {b.code || "—"}
                      </span>
                      {b.is_paid && (
                        <span className="text-xs bg-green-50 text-green-600 px-1.5 py-0.5 rounded">Paid</span>
                      )}
                    </div>
                    <p className="text-2xl font-bold text-gray-900">{available}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{b.name}</p>
                    <div className="mt-2 h-1 bg-gray-100 rounded-full">
                      <div
                        className="h-1 bg-indigo-400 rounded-full"
                        style={{ width: `${total > 0 ? Math.min(100, (used / total) * 100) : 0}%` }}
                      />
                    </div>
                    <p className="text-xs text-gray-400 mt-1">{used} used · {pending} pending · {total} total</p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Leave history */}
          <div className="bg-white rounded-xl border border-gray-100">
            <div className="px-5 py-4 border-b border-gray-100">
              <h3 className="font-semibold text-gray-900">Leave History</h3>
            </div>
            {leaveApplications.length === 0 ? (
              <p className="text-center py-10 text-gray-400 text-sm">No leave applications yet</p>
            ) : (
              <div className="divide-y divide-gray-50">
                {leaveApplications.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-gray-50">
                    <div className="min-w-0">
                      <Link className="text-sm font-medium text-purple-700 hover:underline" href={"/dashboard/hrms/leaves?request="+l.id}>{l.hr_leave_types?.name ?? "Leave"}</Link>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {fmtDate(l.from_date)} → {fmtDate(l.to_date)} · {Number(l.days_count)}d
                      </p>
                      {l.reason && <p className="text-xs text-gray-400 mt-0.5 italic">"{l.reason}"</p>}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                    {isCeo && <ProfileLeaveActions leave={l} onDone={() => { void load(); }} />}
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium capitalize shrink-0", {
                      "bg-yellow-100 text-yellow-700": l.status.startsWith("pending"),
                      "bg-green-100 text-green-700": l.status === "approved",
                      "bg-red-100 text-red-700": l.status === "rejected",
                      "bg-gray-100 text-gray-600": l.status === "cancelled",
                    })}>
                      {l.status.startsWith("pending") ? "pending" : l.status}
                    </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        {/* ── PAYROLL ───────────────────────────────────────────────────────── */}
        <TabsContent value="payroll" className="mt-4">
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-gray-900">Payslip History</h3>
              {canEdit && <div className="flex gap-3 text-sm text-purple-700"><Link href={profileLink(id,"expenses")}>Expenses</Link><Link href={profileLink(id,"tax")}>Tax statement</Link><Link href={profileLink(id,"history")}>Salary changes</Link></div>}</div>
            </div>
            {payslips.length === 0 ? (
              <p className="text-center py-12 text-gray-400 text-sm">No payslips generated yet</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="text-left px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Period</th>
                    <th className="text-right px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Gross</th>
                    <th className="text-right px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Deductions</th>
                    <th className="text-right px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Net Pay</th>
                    <th className="text-left px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payslips.map((p) => (
                    <tr key={p.id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-5 py-3 font-medium"><button className="text-purple-700 hover:underline" onClick={()=>setSelectedSlip(p)}>{MONTHS[p.month - 1]} {p.year}</button></td>
                      <td className="px-5 py-3 text-right hidden sm:table-cell text-gray-600">{fmtINR(Number(p.gross_salary))}</td>
                      <td className="px-5 py-3 text-right hidden sm:table-cell text-red-500">{fmtINR(Number(p.total_deductions))}</td>
                      <td className="px-5 py-3 text-right font-semibold text-gray-900">{fmtINR(Number(p.net_salary))}</td>
                      <td className="px-5 py-3">
                        <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium capitalize", {
                          "bg-gray-100 text-gray-600": p.status === "draft",
                          "bg-green-100 text-green-700": p.status === "generated",
                          "bg-blue-100 text-blue-700": p.status === "sent",
                        })}>
                          {p.status}
                        </span>
                        {canEdit && p.payroll_run_id && ["paid","final"].includes(p.status) &&
                          <Link className="block underline text-xs" href={"/dashboard/hrms/payroll?payments="+p.payroll_run_id}>Payroll run</Link>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </TabsContent>

        {/* ── LEAVE POLICY ──────────────────────────────────────────────────── */}
        <TabsContent value="policy" className="mt-4">
          {viewerWorkspaceId ? (
            <EmployeeLeavePolicyTab
              employeeId={id}
              workspaceId={viewerWorkspaceId}
              viewerRole={viewerRole}
            />
          ) : (
            <div className="text-center py-12 text-gray-400 text-sm">Loading policy data…</div>
          )}
        </TabsContent>

        {/* ── BACKGROUND ────────────────────────────────────────────────────── */}
        <TabsContent value="background" className="mt-4">
          {viewerWorkspaceId ? (
            <EmployeeBackgroundTab
              employeeId={id}
              workspaceId={viewerWorkspaceId}
              viewerRole={viewerRole}
            />
          ) : (
            <div className="text-center py-12 text-gray-400 text-sm">Loading…</div>
          )}
        </TabsContent>

        {/* ── DOCUMENTS ─────────────────────────────────────────────────────── */}
        <TabsContent value="documents" className="mt-4">
          {viewerWorkspaceId ? (
            <EmployeeDocumentsTab
              employeeId={id}
              workspaceId={viewerWorkspaceId}
              viewerRole={viewerRole}
            />
          ) : (
            <div className="text-center py-12 text-gray-400 text-sm">Loading…</div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!selectedSlip} onOpenChange={v=>{if(!v)setSelectedSlip(null);}}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-auto">
          <DialogHeader><DialogTitle>Payslip details</DialogTitle></DialogHeader>
          {selectedSlip && <PayslipView slip={selectedSlip}/>}
        </DialogContent>
      </Dialog>
      <EmployeeEditDialog
        employee={employee}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => load()}
      />

      {/* Create login dialog */}
      <Dialog open={loginOpen} onOpenChange={(o) => { if (!creatingLogin) { setLoginOpen(o); if (!o) setLoginForm({ full_name: "", email: "" }); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Login Account</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-500">
            This creates a login account for <span className="font-medium text-gray-900">{employee.employee_code}</span> and
            emails them their credentials. Their name will then appear across HRMS.
          </p>
          <div className="space-y-3">
            <div>
              <Label>Full Name *</Label>
              <Input
                placeholder="Rahul Sharma"
                value={loginForm.full_name}
                onChange={(e) => setLoginForm((f) => ({ ...f, full_name: e.target.value }))}
              />
            </div>
            <div>
              <Label>Email Address *</Label>
              <Input
                type="email"
                placeholder="rahul@company.com"
                value={loginForm.email}
                onChange={(e) => setLoginForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLoginOpen(false)} disabled={creatingLogin}>Cancel</Button>
            <Button onClick={handleCreateLogin} disabled={creatingLogin}>
              {creatingLogin ? "Creating…" : "Create & Send Invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {deleteOpen && <DepartureDialog id={id} name={fullName??"Employee"} close={()=>setDeleteOpen(false)}
        onSaved={()=>{setDeleteOpen(false);void load()}} />}
    </div>
  );
}
