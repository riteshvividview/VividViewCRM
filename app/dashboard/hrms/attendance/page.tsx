"use client";

import { useLocationChecks } from "@/components/hrms/location-checks";
import { SortSelect } from "@/components/shared/sort-select";
import { sortPeople, type SortKey } from "@/lib/sort-people";
import { AttendanceFix } from "@/components/hrms/attendance-fix";
import { TeamAttendance, AttendanceLocations } from "@/components/hrms/attendance-team";
import { LateReasons } from "@/components/hrms/late-reasons";
import { useHrmsLive } from "@/components/hrms/hrms-live";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Clock, CheckCircle2, XCircle, AlertCircle, ChevronLeft, ChevronRight,
  LogIn, LogOut, Coffee, Home, PartyPopper, Settings, Fingerprint, Wand2, Map as MapIcon, ClipboardEdit,
  TrendingUp, Download, ListChecks,
} from "@/components/shared/fa-icons";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { UserRole } from "@/types";
import { EarlyClockOut } from "@/components/hrms/early-clock-out";
import { punchSource, sourceLabel, staffSourceLabel, type PunchSource } from "@/lib/hrms/punch-source";

import { readPosition } from "@/lib/hrms/geo";
import { nextDay } from "@/lib/hrms/cycle";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
// ── Shared types ────────────────────────────────────────────────────────────

interface PunchLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  address: string | null;
  captured_at: string;
  distance_meters: number | null;
  zone: "office" | "remote" | null;
}

interface PunchAttendance {
  id: string;
  date: string;
  check_in: string | null;
  check_out: string | null;
  source?: string | null;
  check_in_source?: string | null;
  check_out_source?: string | null;
  check_in_location?: PunchLocation | null;
  check_out_location?: PunchLocation | null;
  work_minutes: number;
  late_minutes: number;
  overtime_minutes: number;
  early_leave_minutes: number;
  early_leave_reason?: string | null;
  total_break_minutes: number;
  status: string;
  work_mode: string;
}

interface ShiftInfo {
  id: string;
  name: string;
  code: string;
  start_time: string;
  end_time: string;
  is_night_shift: boolean;
  is_flexible: boolean;
  working_days: number[];
  full_day_threshold_minutes?: number;
  half_day_threshold_minutes?: number;
}

interface BreakRecord {
  id: string;
  break_start: string;
  break_end: string | null;
  break_type: string;
}

/** Small label under a time: Scanner, ViVi, ViVi phone, Keka or Set by HR. */
function SourceTag({ s }: { s: PunchSource | null }) {
  if (!s) return null;
  const tone = s === "scanner" ? "bg-violet-50 text-violet-700" : s === "web" || s === "mobile" ? "bg-sky-50 text-sky-700" : s === "manual" ? "bg-amber-50 text-amber-700" : "bg-gray-100 text-gray-600";
  return <span className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`}>{sourceLabel(s)}</span>;
}

interface CalendarDay {
  recorded?: boolean;
  date: string;
  status: string;
  check_in: string | null;
  check_out: string | null;
  source?: string | null;
  check_in_source?: string | null;
  check_out_source?: string | null;
  work_minutes: number;
  late_minutes: number;
  overtime_minutes: number;
  total_break_minutes: number;
  is_holiday: boolean;
  holiday_name: string | null;
  is_weekend: boolean;
  shift: { id: string; name: string; code: string } | null;
  work_mode?: string | null;
  staff_reason?: string | null;
  early_leave_reason?: string | null;
  excused?: boolean;
  excuse_reason?: string | null;
  corrected?: boolean;
  leave_name?: string | null;
  leave_half_day?: boolean;
}

interface CorrectionQuota { allowed: number; used: number; used_for: string | null; used_status: string | null; cycle_from: string; cycle_to: string }

interface TeamRecord {
  id: string;
  employee_id: string;
  status: string;
  check_in: string | null;
  check_out: string | null;
  source?: string | null;
  check_in_source?: string | null;
  check_out_source?: string | null;
  work_minutes: number;
  late_minutes: number | null;
  early_leave_reason?: string | null;
  work_mode: string | null;
  hr_shifts: { code: string } | null;
  hr_employees: {
    employee_code: string;
    designation: string;
    full_name?: string | null; profiles: { full_name: string; avatar_url: string | null } | null;
  } | null;
}

interface AttendanceCorrection {
  id: string;
  employee_id: string;
  date: string;
  field: string;
  old_value: string | null;
  new_value: string;
  reason: string;
  status: string;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  hr_employees: {
    employee_code: string;
    designation: string | null;
    full_name?: string | null; profiles: { full_name: string; avatar_url: string | null } | null;
  } | null;
}

interface ReportRow {
  employee: {
    id: string;
    employee_code: string;
    designation: string | null;
    department: { id: string | null; name: string } | null;
    profile: { full_name: string; avatar_url: string | null } | null;
  };
  counts: Record<string, number>;
  working_days: number;
  present_days: number;
  attendance_percentage: number;
  total_work_minutes: number;
  total_overtime_minutes: number;
  total_late_minutes: number;
}

// ── Analytics shared types ───────────────────────────────────────────────────

interface DailyTrendPoint {
  date: string;
  present: number;
  late: number;
  half_day: number;
  absent: number;
  on_leave: number;
  work_from_home: number;
  holiday: number;
  weekend: number;
}

interface DepartmentBreakdown {
  department_id: string | null;
  department_name: string;
  employee_count: number;
  attendance_percentage: number;
}

interface LatecomerRow {
  employee: ReportRow["employee"];
  late_count: number;
  total_late_minutes: number;
}

interface ComplianceRecord {
  employee: ReportRow["employee"];
  date: string;
  status: string;
  late_minutes: number;
  is_regularized: boolean;
}

interface PayrollRow {
  employee: ReportRow["employee"];
  working_days: number;
  present_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  half_day_count: number;
  late_count: number;
  lop_days: number;
  payable_days: number;
  overtime_hours: number;
  attendance_percentage: number;
}

interface AnalyticsSummary {
  employee_count: number;
  avg_attendance_percentage: number;
  total_present: number;
  total_late: number;
  total_half_day: number;
  total_absent: number;
  total_on_leave: number;
  total_work_from_home: number;
  total_late_minutes: number;
  total_overtime_minutes: number;
}

interface AnalyticsResponse {
  year: number;
  month: number;
  scope: "workspace" | "team";
  summary: AnalyticsSummary;
  daily_trend: DailyTrendPoint[];
  department_breakdown: DepartmentBreakdown[];
  top_latecomers: LatecomerRow[];
  reports: ReportRow[];
  compliance_records: ComplianceRecord[];
}

// ── Shared constants / helpers ─────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const STATUS_CONFIG: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  present: { label: "Present", icon: <CheckCircle2 className="h-3.5 w-3.5" />, color: "text-green-600 bg-green-50" },
  late: { label: "Late", icon: <AlertCircle className="h-3.5 w-3.5" />, color: "text-yellow-600 bg-yellow-50" },
  half_day: { label: "Half Day", icon: <AlertCircle className="h-3.5 w-3.5" />, color: "text-orange-600 bg-orange-50" },
  work_from_home: { label: "WFH", icon: <Home className="h-3.5 w-3.5" />, color: "text-purple-600 bg-purple-50" },
  on_leave: { label: "On Leave", icon: <Clock className="h-3.5 w-3.5" />, color: "text-blue-600 bg-blue-50" },
  holiday: { label: "Holiday", icon: <PartyPopper className="h-3.5 w-3.5" />, color: "text-pink-600 bg-pink-50" },
  weekend: { label: "Weekend", icon: <Coffee className="h-3.5 w-3.5" />, color: "text-gray-500 bg-gray-100" },
  absent: { label: "Absent", icon: <XCircle className="h-3.5 w-3.5" />, color: "text-red-600 bg-red-50" },
  // Today before the shift has ended, and days still to come: not absent yet.
  not_in_yet: { label: "Not in yet", icon: <Clock className="h-3.5 w-3.5" />, color: "text-amber-600 bg-amber-50" },
  upcoming: { label: "", icon: null, color: "text-gray-400 bg-white" },
};

function istToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function currentISTMonth() {
  const [y, m] = istToday().split("-").map(Number);
  return { year: y, month: m };
}

function fmtTime(ts: string | null) {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

function fmtMinutes(mins: number) {
  if (!mins) return "—";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m > 0 ? `${m}m` : ""}`.trim();
}

function fmtTimeOfDay(t: string) {
  const [h, m] = t.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

function initials(name: string) {
  return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

const pad = (n: number) => String(n).padStart(2, "0");

const STATUS_CHART_COLORS: Record<string, string> = {
  present: "#22c55e",
  late: "#eab308",
  half_day: "#f97316",
  work_from_home: "#a855f7",
  on_leave: "#3b82f6",
  absent: "#ef4444",
};

/** Triggers a client-side CSV download from tabular data. */
function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers, ...rows].map((row) => row.map(escape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Corrections shared constants / helpers ─────────────────────────────────

const CORRECTION_FIELD_LABELS: Record<string, string> = {
  check_in: "Check-in Time",
  check_out: "Check-out Time",
  status: "Status",
  work_mode: "Work Mode",
};

const CORRECTION_STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  cancelled: "bg-gray-100 text-gray-600",
};

function fmtCorrectionValue(field: string, value: string | null) {
  if (value === null || value === "") return "—";
  if (field === "status") return STATUS_CONFIG[value]?.label ?? value;
  if (field === "work_mode") return value === "work_from_home" ? "Work From Home" : "Office";
  return value;
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function AttendancePage() {
  const asked = useSearchParams().get("tab");
  const employeeParam=useSearchParams().get("employee_id");
  const requested=employeeParam && /^[a-f0-9-]{36}$/i.test(employeeParam) ? employeeParam : null;
  const [role, setRole] = useState<UserRole>("employee");
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  // Bumped after a Keka sync so the Team and Locations tabs reload.

  const isHRLevel = role === "super_admin" || role === "hr";
  const isTeamLead = role === "team_lead";
  // The CEOs (super admins) are the bosses: no attendance of their own to look at.
  const isBoss = role === "super_admin";

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoadingProfile(false); return; }

      const { data: profile } = await supabase.from("profiles").select("role").eq("user_id", user.id).single();
      if (profile?.role) setRole(profile.role as UserRole);

      const { data: emp } = await supabase.from("hr_employees").select("id").eq("user_id", user.id).maybeSingle();
      setEmployeeId(emp?.id ?? null);

      setLoadingProfile(false);
    })();
  }, []);

  if (loadingProfile) {
    return (
      <div className="space-y-6">
        <PageHeader title="Attendance" subtitle="Loading…" />
        <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
      </div>
    );
  }

  // ?tab= opens one tab directly (links from notifications and the home page).
  const tabs = [...(isBoss ? [] : ["my"]), ...(isBoss && !requested ? [] : ["calendar"]), ...(isHRLevel ? ["dashboard", "reports", "locations"] : []), ...(isHRLevel || isTeamLead ? ["team", "corrections"] : [])];
  // HR and the CEO land on Team: who is in today, then the dashboard.
  // Staff land on their calendar first.
  const tab = asked && tabs.includes(asked) ? asked : isHRLevel ? "team" : "calendar";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance"
        subtitle="Punches, shifts, calendar and team attendance"
        actions={isHRLevel && (
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard/hrms/attendance/shifts">
              <Button variant="outline" size="sm" className="gap-2"><Settings className="h-4 w-4" />Manage Shifts</Button>
            </Link>
            <Link href="/dashboard/hrms/attendance/biometric">
              <Button variant="outline" size="sm" className="gap-2"><Fingerprint className="h-4 w-4" />Biometric Devices</Button>
            </Link>
            <Link href="/dashboard/hrms/attendance/automation">
              <Button variant="outline" size="sm" className="gap-2"><Wand2 className="h-4 w-4" />Automation</Button>
            </Link>
            <Link href="/dashboard/hrms/attendance/map">
              <Button variant="outline" size="sm" className="gap-2"><MapIcon className="h-4 w-4" />Attendance Map</Button>
            </Link>
          </div>
        )}
      />

      <Tabs key={tab} defaultValue={tab} className="w-full">
        <TabsList className="flex-wrap h-auto gap-1">
          {(!isBoss || requested) && <TabsTrigger value="calendar">Calendar</TabsTrigger>}
          {!isBoss && <TabsTrigger value="my">My Attendance</TabsTrigger>}
          {(isHRLevel || isTeamLead) && <TabsTrigger value="team">{isTeamLead ? "Team Attendance" : "Team"}</TabsTrigger>}
          {isHRLevel && <TabsTrigger value="dashboard">Dashboard</TabsTrigger>}
          {(isHRLevel || isTeamLead) && <TabsTrigger value="corrections">Corrections</TabsTrigger>}
          {isHRLevel && <TabsTrigger value="locations">Locations</TabsTrigger>}
          {isHRLevel && <TabsTrigger value="reports">Reports</TabsTrigger>}
        </TabsList>

        <TabsContent value="my">
          {employeeId && <ReasonsWaitlist />}
          <MyAttendanceTab employeeId={employeeId} />
        </TabsContent>

        <TabsContent value="calendar">
          {employeeId && !requested && !isBoss && <ReasonsWaitlist />}
          <CalendarTab key={requested} employeeId={isHRLevel && requested ? requested : employeeId} selfId={employeeId} isHRLevel={isHRLevel} />
        </TabsContent>

        {isHRLevel && (
          <TabsContent value="dashboard">
            <DashboardTab />
          </TabsContent>
        )}

        {(isHRLevel || isTeamLead) && (
          <TabsContent value="team">
            <TeamAttendance isTeamLead={isTeamLead} />
            {isTeamLead && <div className="mt-6"><TeamMonthlySummary /></div>}
          </TabsContent>
        )}

        {(isHRLevel || isTeamLead) && (
          <TabsContent value="corrections">
            <CorrectionsTab key={requested} target={isHRLevel?requested:null} isHRLevel={isHRLevel} />
          </TabsContent>
        )}

        {isHRLevel && (
          <TabsContent value="locations">
            <AttendanceLocations />
          </TabsContent>
        )}

        {isHRLevel && (
          <TabsContent value="reports">
            <ReportsTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

// ── My Attendance Tab ───────────────────────────────────────────────────────

const ACTION_LABEL: Record<string, string> = {
  check_in: "Checked in successfully",
  check_out: "Checked out successfully",
  break_start: "Break started",
  break_end: "Break ended",
};

interface PunchCoordinates {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

/** Best-effort GPS capture. Resolves to null on denial/timeout/unsupported — punch always proceeds. */
function getCurrentCoordinates(): Promise<PunchCoordinates | null> {
  return readPosition().then((r) => (typeof r === "string" ? null : r));
}

function InfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-gray-50 p-3">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-sm font-semibold text-gray-900 mt-0.5">{value}</p>
    </div>
  );
}

function MyAttendanceTab({ employeeId }: { employeeId: string | null }) {
  const locChecks = useLocationChecks();
  const [data, setData] = useState<{ attendance: PunchAttendance | null; shift: ShiftInfo | null; active_break: BreakRecord | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [confirmEarly, setConfirmEarly] = useState(false);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async (silent?: unknown) => {
    if (silent !== true) setLoading(true); // live refreshes stay quiet
    try {
      const res = await fetch("/api/hrms/attendance/punch");
      const json = await res.json();
      if (res.ok) setData(json);
      else toast.error(json.error ?? "Failed to load attendance");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (employeeId) load(); else setLoading(false); }, [employeeId, load]);
  useHrmsLive(() => load(true));

  async function act(action: string, earlyReason?: string) {
    setActing(true);
    try {
      const location = action === "check_in" || action === "check_out" ? await getCurrentCoordinates() : null;
      if ((action === "check_in" || action === "check_out") && !location && locChecks.applies) { toast.error("Turn on location to clock in or out, then try again."); return; }
      const res = await fetch("/api/hrms/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, location, early_reason: earlyReason }),
      });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? "Action failed"); return; }
      toast.success(ACTION_LABEL[action] ?? "Done");
      window.dispatchEvent(new Event("hrms:punch"));

      const locationField = action === "check_in" ? "check_in_location" : action === "check_out" ? "check_out_location" : null;
      if (locationField && json.attendance?.[locationField]?.zone === "remote") {
        toast.info("Marked as Remote Attendance — you're outside the office area");
      }

      await load();
    } finally {
      setActing(false);
    }
  }

  if (!employeeId) {
    return (
      <div className="bg-white rounded-xl border border-gray-100 p-8 text-center text-sm text-gray-400">
        No employee record is linked to your account yet. Contact HR.
      </div>
    );
  }

  if (loading) {
    return <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />;
  }

  const attendance = data?.attendance;
  const shift = data?.shift;
  const activeBreak = data?.active_break;
  // No punch yet today: "Not in yet" until the shift ends, then "Absent".
  const nowMin = (() => { const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }).split(":"); return Number(h) * 60 + Number(m); })();
  const shiftEnd = shift?.end_time ? Number(shift.end_time.slice(0, 2)) * 60 + Number(shift.end_time.slice(3, 5)) : null;
  const sc = STATUS_CONFIG[attendance?.status ?? (shiftEnd === null || nowMin < shiftEnd ? "not_in_yet" : "absent")];

  const hasCheckedIn = !!attendance?.check_in;
  const hasCheckedOut = !!attendance?.check_out;
  // Must stay till the later of 9 hours from check-in and the shift end (6:45 pm): coming in early doesn't mean leaving early.
  const inAt = attendance?.check_in ? new Date(attendance.check_in) : null;
  const nineH = inAt ? new Date(inAt.getTime() + (shift?.full_day_threshold_minutes ?? 540) * 60000) : null;
  const shiftEndAt = inAt && shift?.end_time ? new Date(`${inAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T${shift.end_time.slice(0, 5)}:00+05:30`) : null;
  const outBy = nineH && shiftEndAt && shiftEndAt > nineH ? shiftEndAt : nineH;
  const needMin = inAt && outBy ? Math.round((outBy.getTime() - inAt.getTime()) / 60000) : (shift?.full_day_threshold_minutes ?? 540);
  const outLeft = outBy && !hasCheckedOut ? Math.max(0, Math.ceil((outBy.getTime() - now.getTime()) / 60000)) : 0;
  const insideMin = inAt ? Math.max(0, ((hasCheckedOut && attendance?.check_out ? new Date(attendance.check_out) : now).getTime() - inAt.getTime()) / 60000) : 0;
  // Came in after the grace time: already a half day, so only warn when leaving would make it absent.
  const warnOut = attendance?.status === "half_day" ? insideMin < (shift?.half_day_threshold_minutes ?? 270) : outLeft > 0;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-gray-100 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-sm text-gray-500">
              {now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}
            </p>
            <p className="text-3xl font-bold text-gray-900 mt-1 tabular-nums">
              {now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" })}
            </p>
            {shift && (
              <p className="text-xs text-gray-400 mt-1">
                Shift: {shift.name}{" "}
                {shift.is_flexible ? "(Flexible)" : `(${fmtTimeOfDay(shift.start_time)} – ${fmtTimeOfDay(shift.end_time)})`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 self-start sm:self-center">
            {(attendance?.check_in_location?.zone === "remote" || attendance?.check_out_location?.zone === "remote") && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium bg-amber-50 text-amber-600">
                <Home className="h-3.5 w-3.5" />Remote
              </div>
            )}
            <div className={cn("inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium", sc.color)}>
              {sc.icon}{sc.label}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
          <InfoBlock label="Check In" value={fmtTime(attendance?.check_in ?? null) + (attendance?.check_in && punchSource(attendance, "in") ? ` · ${staffSourceLabel(punchSource(attendance, "in"))}` : "")} />
          <InfoBlock label="Check Out" value={fmtTime(attendance?.check_out ?? null) + (attendance?.check_out && punchSource(attendance, "out") ? ` · ${staffSourceLabel(punchSource(attendance, "out"))}` : "")} />
          <InfoBlock label="Worked" value={attendance?.work_minutes ? fmtMinutes(attendance.work_minutes) : "—"} />
          <InfoBlock
            label="Break"
            value={activeBreak ? "In progress" : attendance?.total_break_minutes ? fmtMinutes(attendance.total_break_minutes) : "—"}
          />
        </div>

        {(attendance?.late_minutes ?? 0) > 0 && (
          <p className="text-xs text-yellow-600 mt-3">Late by {attendance!.late_minutes} minute{attendance!.late_minutes === 1 ? "" : "s"}</p>
        )}
        {(attendance?.overtime_minutes ?? 0) > 0 && (
          <p className="text-xs text-indigo-600 mt-1">Overtime: {fmtMinutes(attendance!.overtime_minutes)}</p>
        )}

        <div className="flex flex-wrap gap-2 mt-5">
          {!hasCheckedIn && (
            <Button onClick={() => act("check_in")} disabled={acting} className="gap-2">
              <LogIn className="h-4 w-4" />Check In
            </Button>
          )}
          {hasCheckedIn && !hasCheckedOut && !activeBreak && (
            <Button variant="outline" onClick={() => act("break_start")} disabled={acting} className="gap-2">
              <Coffee className="h-4 w-4" />Start Break
            </Button>
          )}
          {hasCheckedIn && !hasCheckedOut && activeBreak && (
            <Button variant="outline" onClick={() => act("break_end")} disabled={acting} className="gap-2">
              <Coffee className="h-4 w-4" />End Break
            </Button>
          )}
          {hasCheckedIn && !hasCheckedOut && (
            <Button variant="destructive" onClick={() => (warnOut ? setConfirmEarly(true) : act("check_out"))} disabled={acting} className="gap-2">
              <LogOut className="h-4 w-4" />Check Out
            </Button>
          )}
          {hasCheckedOut && (
            <p className="text-sm text-gray-500 self-center">You&apos;ve completed your attendance for today.</p>
          )}
          {hasCheckedIn && !hasCheckedOut && (
            <span className="self-center inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />Not clocked out yet
            </span>
          )}
          {attendance?.early_leave_reason && (
            <p className="w-full text-xs text-gray-500">Early clock-out reason: {attendance.early_leave_reason}</p>
          )}
          {outBy && (
            <EarlyClockOut open={confirmEarly} onOpenChange={setConfirmEarly} outBy={outBy} minutesLeft={outLeft} fullMinutes={needMin} halfMinutes={shift?.half_day_threshold_minutes} busy={acting}
              onConfirm={async (reason) => { await act("check_out", reason); setConfirmEarly(false); }} />
          )}
        </div>
      </div>

      <MyCorrectionsSection employeeId={employeeId} />
    </div>
  );
}

// ── My Correction Requests ───────────────────────────────────────────────────

const fmtShort = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const CORRECTIONS_CHANGED = "vivi-corrections-changed";

/** "You get 1 correction per cycle" note, with what is left. */
function QuotaNote({ quota }: { quota: CorrectionQuota | null }) {
  if (!quota) return null;
  return (
    <p className={cn("rounded-lg px-3 py-2 text-xs leading-relaxed", quota.used ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800")}>
      You get <b>1 correction per cycle</b> ({fmtShort(quota.cycle_from)} to {fmtShort(quota.cycle_to)}).{" "}
      {quota.used
        ? <>This cycle&apos;s is used, for {fmtShort(quota.used_for!)}{quota.used_status ? ` (${quota.used_status})` : ""}. The next one opens on {fmtShort(nextDay(quota.cycle_to))}.</>
        : <>You have 1 left this cycle.</>}
    </p>
  );
}

/** The staff member's own corrections and this cycle's allowance. */
function useMyCorrections(enabled: boolean) {
  const [corrections, setCorrections] = useState<AttendanceCorrection[]>([]);
  const [quota, setQuota] = useState<CorrectionQuota | null>(null);
  const [loading, setLoading] = useState(enabled);
  const load = useCallback(async (silent?: unknown) => {
    if (!enabled) return;
    if (silent !== true) setLoading(true); // live refreshes stay quiet
    try {
      const res = await fetch("/api/hrms/attendance/corrections?status=all");
      const json = await res.json();
      if (res.ok) { setCorrections(json.corrections ?? []); setQuota(json.quota ?? null); }
    } finally {
      setLoading(false);
    }
  }, [enabled]);
  useEffect(() => {
    load();
    window.addEventListener(CORRECTIONS_CHANGED, load);
    return () => window.removeEventListener(CORRECTIONS_CHANGED, load);
  }, [load]);
  useHrmsLive(() => load(true));
  return { corrections, quota, loading, load };
}

/** Ask for a correction on one day. Used from the corrections list and from a calendar day. */
function CorrectionDialog({ open, onOpenChange, initialDate, quota }: { open: boolean; onOpenChange: (v: boolean) => void; initialDate: string; quota: CorrectionQuota | null }) {
  const [date, setDate] = useState(initialDate);
  const [field, setField] = useState("status");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDate(initialDate); setField("status"); setValue(""); setReason("");
  }, [open, initialDate]);

  async function submit() {
    if (!value) { toast.error("Select a value to request"); return; }
    if (!reason.trim()) { toast.error("Please provide a reason"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/hrms/attendance/corrections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, field, requested_value: value, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to submit request");
      toast.success("Correction request submitted");
      onOpenChange(false);
      window.dispatchEvent(new Event(CORRECTIONS_CHANGED));
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const used = !!quota?.used;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Request Attendance Correction</DialogTitle>
        </DialogHeader>
        <QuotaNote quota={quota} />
          <div className="space-y-3 py-2">
            <div>
              <Label>Date</Label>
              <Input type="date" value={date} max={istToday()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <Label>Field</Label>
              <Select value={field} onValueChange={(v) => { setField(v); setValue(""); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CORRECTION_FIELD_LABELS).map(([k, label]) => (
                    <SelectItem key={k} value={k}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Requested Value</Label>
              {(field === "check_in" || field === "check_out") && (
                <Input type="time" value={value} onChange={(e) => setValue(e.target.value)} />
              )}
              {field === "status" && (
                <Select value={value} onValueChange={setValue}>
                  <SelectTrigger><SelectValue placeholder="Select status" /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(STATUS_CONFIG).map(([k, cfg]) => (
                      <SelectItem key={k} value={k}>{cfg.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {field === "work_mode" && (
                <Select value={value} onValueChange={setValue}>
                  <SelectTrigger><SelectValue placeholder="Select work mode" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="office">Office</SelectItem>
                    <SelectItem value="work_from_home">Work From Home</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>
            <div>
              <Label>Reason</Label>
              <Textarea placeholder="Explain why this correction is needed" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={saving || used}>{saving ? "Submitting…" : used ? "Used this cycle" : "Submit Request"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Staff waiting list: days that need a reason, including forgotten clock-outs. */
function ReasonsWaitlist() {
  return <LateReasons />;
}

function MyCorrectionsSection({ employeeId }: { employeeId: string }) {
  const { corrections, quota, loading } = useMyCorrections(!!employeeId);
  const [open, setOpen] = useState(false);

  async function cancelRequest(id: string) {
    const res = await fetch(`/api/hrms/attendance/corrections/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
    const json = await res.json();
    if (!res.ok) { toast.error(json.error ?? "Failed to cancel request"); return; }
    toast.success("Request cancelled");
    window.dispatchEvent(new Event(CORRECTIONS_CHANGED));
  }

  if (!employeeId) return null;

  return (
    <div className="bg-white rounded-xl border border-gray-100 space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">My Correction Requests</h3>
        <Button size="sm" variant="outline" className="gap-2" onClick={() => setOpen(true)}>
          <ClipboardEdit className="h-4 w-4" />Request Correction
        </Button>
      </div>
      <QuotaNote quota={quota} />

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100">
              <th className="text-left px-2 py-2 text-xs font-medium text-gray-500 uppercase tracking-wide">Date</th>
              <th className="text-left px-2 py-2 text-xs font-medium text-gray-500 uppercase tracking-wide">Field</th>
              <th className="text-left px-2 py-2 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Change</th>
              <th className="text-left px-2 py-2 text-xs font-medium text-gray-500 uppercase tracking-wide">Status</th>
              <th className="text-right px-2 py-2 text-xs font-medium text-gray-500 uppercase tracking-wide">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(2)].map((_, i) => (
                <tr key={i} className="border-b border-gray-50">
                  {[...Array(5)].map((_, j) => <td key={j} className="px-2 py-2"><div className="h-4 bg-gray-100 rounded animate-pulse" /></td>)}
                </tr>
              ))
            ) : corrections.length === 0 ? (
              <tr><td colSpan={5} className="text-center py-8 text-gray-400">No correction requests yet</td></tr>
            ) : (
              corrections.map((c) => (
                <tr key={c.id} className="border-b border-gray-50">
                  <td className="px-2 py-2 text-gray-600 whitespace-nowrap">{c.date}</td>
                  <td className="px-2 py-2 text-gray-700">{CORRECTION_FIELD_LABELS[c.field] ?? c.field}</td>
                  <td className="px-2 py-2 hidden sm:table-cell text-gray-500">
                    {fmtCorrectionValue(c.field, c.old_value)} → {fmtCorrectionValue(c.field, c.new_value)}
                  </td>
                  <td className="px-2 py-2">
                    <Badge className={cn("text-[10px]", CORRECTION_STATUS_STYLE[c.status] ?? "bg-gray-100 text-gray-600")}>{c.status}</Badge>
                  </td>
                  <td className="px-2 py-2 text-right">
                    {c.status === "pending" ? (
                      <Button variant="ghost" size="sm" className="h-7 text-gray-500" onClick={() => cancelRequest(c.id)}>Cancel</Button>
                    ) : (
                      <span className="text-xs text-gray-400">{c.review_note ?? "—"}</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <CorrectionDialog open={open} onOpenChange={setOpen} initialDate={istToday()} quota={quota} />
    </div>
  );
}

// ── Calendar Tab ────────────────────────────────────────────────────────────

const CALENDAR_STATUS: typeof STATUS_CONFIG = {
  ...STATUS_CONFIG,
  no_timings: { label: "No timings", icon: null, color: "text-gray-500 bg-gray-50" },
};

function CalendarTab({ employeeId, selfId, isHRLevel }: { employeeId: string | null; selfId: string | null; isHRLevel: boolean }) {
  const [employees, setEmployees] = useState<{ id: string; label: string }[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<string>("");
  const params=useSearchParams();
  const [month, setMonth] = useState(()=>{
    const year=Number(params.get("year")),month=Number(params.get("month"));
    return Number.isInteger(year)&&year>=2000&&year<=2100&&Number.isInteger(month)&&month>=1&&month<=12 ? {year,month}:currentISTMonth();
  });
  const [days, setDays] = useState<CalendarDay[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (employeeId) setSelectedEmployee(employeeId);
  }, [employeeId]);

  useEffect(() => {
    if (!isHRLevel) return;
    (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from("hr_employees")
        .select("id, employee_code, full_name, profiles(full_name)")
        .in("status", ["active","on_notice"])
        .order("employee_code");
      setEmployees(
        (data ?? []).map((e) => {
          const profile = e.profiles as unknown as { full_name: string } | null;
          return { id: e.id, label: `${profile?.full_name ?? e.full_name ?? e.employee_code} (${e.employee_code})` };
        })
      );
    })();
  }, [isHRLevel]);

  const load = useCallback(async (silent?: unknown) => {
    if (!selectedEmployee) { setLoading(false); return; }
    if (silent !== true) setLoading(true); // live refreshes stay quiet
    try {
      setDays([]);
      const res = await fetch(`/api/hrms/attendance/calendar?employee_id=${encodeURIComponent(selectedEmployee)}&year=${month.year}&month=${month.month}`);
      const json = await res.json();
      if (res.ok) setDays(json.days ?? []);
      else toast.error(json.error ?? "Failed to load calendar");
    } finally {
      setLoading(false);
    }
  }, [selectedEmployee, month]);

  useEffect(() => { load(); }, [load]);
  useHrmsLive(() => load(true));

  // People looking at their own calendar can ask for a correction from a day.
  const canRequest = !!selfId && selectedEmployee === selfId;
  const mine = useMyCorrections(canRequest);
  const [askDate, setAskDate] = useState<string | null>(null);
  const byDate = new Map<string, AttendanceCorrection[]>();
  for (const c of canRequest ? mine.corrections : []) byDate.set(c.date, [...(byDate.get(c.date) ?? []), c]);

  if (!selectedEmployee && !isHRLevel) {
    return (
      <div className="bg-white rounded-xl border border-gray-100 p-8 text-center text-sm text-gray-400">
        No employee record is linked to your account yet. Contact HR.
      </div>
    );
  }

  const cur = currentISTMonth();
  const isCurrentMonth = month.year === cur.year && month.month === cur.month;
  const firstDayOffset = new Date(`${month.year}-${pad(month.month)}-01T00:00:00Z`).getUTCDay();

  const counts: Record<string, number> = {};
  // Days still to come are not counted.
  for (const d of days) if (d.status !== "upcoming") counts[d.status] = (counts[d.status] ?? 0) + 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month - 2, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="font-semibold text-gray-900 w-28 text-center">{MONTHS[month.month - 1]} {month.year}</span>
          <Button variant="outline" size="icon" disabled={isCurrentMonth} onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        {isHRLevel && selectedEmployee && <Link className="text-sm text-purple-700 underline" href={"/dashboard/hrms/employees/"+encodeURIComponent(selectedEmployee)+"?tab=attendance"}>Employee profile</Link>}
        {isHRLevel && employees.length > 0 && (
          <Select value={selectedEmployee} onValueChange={setSelectedEmployee}>
            <SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Select employee" /></SelectTrigger>
            <SelectContent>
              {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      {canRequest && <QuotaNote quota={mine.quota} />}

      {!loading && days.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(counts).map(([status, count]) => {
            const sc = CALENDAR_STATUS[status] ?? STATUS_CONFIG.absent;
            return (
              <span key={status} className={cn("inline-flex items-center gap-1 px-2 py-1 rounded-full font-medium", sc.color)}>
                {sc.icon}{sc.label}: {count}
              </span>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="h-80 bg-gray-100 rounded-xl animate-pulse" />
      ) : (
        <div className="bg-white rounded-xl border border-gray-100 p-2 sm:p-4">
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-center text-[10px] sm:text-xs font-semibold text-gray-400 py-1 uppercase">{w}</div>
            ))}
            {Array.from({ length: firstDayOffset }).map((_, i) => <div key={`empty-${i}`} />)}
            {days.map((day) => (
              <CalendarDayCell key={day.date} day={day} corrections={byDate.get(day.date) ?? []}
                canRequest={canRequest} quotaUsed={!!mine.quota?.used} onRequest={() => setAskDate(day.date)}
                hrEdit={day.recorded && isHRLevel ? <AttendanceFix employee={selectedEmployee} date={day.date} refresh={load} label="Edit" /> : null} />
            ))}
          </div>
        </div>
      )}
      {canRequest && <CorrectionDialog open={!!askDate} onOpenChange={(v) => { if (!v) setAskDate(null); }} initialDate={askDate ?? istToday()} quota={mine.quota} />}
    </div>
  );
}

/** One calendar day. Hover (or tap) shows everything about the day, read-only, with "Request correction". */
function CalendarDayCell({ day, corrections, canRequest, quotaUsed, onRequest, hrEdit }: {
  day: CalendarDay; corrections: AttendanceCorrection[]; canRequest: boolean; quotaUsed: boolean; onRequest: () => void; hrEdit: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hover = (v: boolean) => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(v), v ? 120 : 180); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const sc = CALENDAR_STATUS[day.status] ?? STATUS_CONFIG.absent;
  const [textCls, bgCls] = sc.color.split(" ");
  const dayNum = Number(day.date.split("-")[2]);
  const isToday = day.date === istToday();
  const upcoming = day.status === "upcoming";
  const inSrc = punchSource(day, "in"), outSrc = punchSource(day, "out");
  const pending = corrections.some((c) => c.status === "pending");
  const longDate = new Date(day.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="flex items-start justify-between gap-3 text-xs"><span className="shrink-0 text-gray-500">{k}</span><span className="text-right font-medium text-gray-800">{v}</span></div>
  );

  const cell = (
    <div
      className={cn("rounded-lg border p-1 sm:p-1.5 min-h-[58px] sm:min-h-[80px] flex flex-col gap-1 text-left", bgCls, isToday ? "ring-2 ring-indigo-400 border-indigo-200" : "border-gray-100", !upcoming && "cursor-pointer hover:border-indigo-300")}
    >
      <div className="flex items-center justify-between">
        <span className={cn("text-xs sm:text-sm font-semibold", textCls)}>{dayNum}</span>
        <span className="flex items-center gap-1">
          {(day.excused || pending || day.corrected) && <span className={cn("h-1.5 w-1.5 rounded-full", pending ? "bg-amber-500" : day.excused ? "bg-emerald-500" : "bg-indigo-500")} title={pending ? "Correction pending" : day.excused ? "Excused" : "Corrected"} />}
          {day.shift && <span className="text-[9px] text-gray-400 hidden sm:inline">{day.shift.code}</span>}
        </span>
      </div>
      <div className="mt-auto">
        <span className={cn("inline-flex items-center gap-0.5 text-[9px] sm:text-[11px] font-medium", textCls)}>
          {sc.icon}<span className="hidden sm:inline">{sc.label}</span>
        </span>
        {day.check_in && (
          <p className="text-[9px] text-gray-400 mt-0.5 hidden sm:block">
            {fmtTime(day.check_in)}{day.check_out ? ` – ${fmtTime(day.check_out)}` : ""}
          </p>
        )}
        {day.excused && <p className="text-[9px] font-medium text-emerald-600 hidden sm:block">Excused</p>}
        {day.work_minutes > 0 && <p className="text-[9px] font-medium text-gray-500 hidden sm:block">{fmtMinutes(day.work_minutes)}</p>}
        {hrEdit && <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>{hrEdit}</div>}
        {day.is_holiday && day.holiday_name && (
          <p className="text-[9px] text-pink-500 mt-0.5 truncate hidden sm:block" title={day.holiday_name}>{day.holiday_name}</p>
        )}
      </div>
    </div>
  );
  if (upcoming) return cell;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}>{cell}</PopoverTrigger>
      <PopoverContent className="w-72 space-y-2 p-3" onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-semibold text-gray-900">{longDate}</p>
          <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", sc.color)}>{sc.icon}{sc.label || "—"}</span>
        </div>
        <div className="space-y-1.5 border-t border-gray-100 pt-2">
          {day.shift && <Row k="Shift" v={day.shift.name} />}
          <Row k="Check in" v={day.check_in ? <>{fmtTime(day.check_in)}{inSrc && <span className="ml-1 text-gray-400">· {(canRequest ? staffSourceLabel : sourceLabel)(inSrc)}</span>}</> : "—"} />
          <Row k="Check out" v={day.check_out ? <>{fmtTime(day.check_out)}{outSrc && <span className="ml-1 text-gray-400">· {(canRequest ? staffSourceLabel : sourceLabel)(outSrc)}</span>}</> : "—"} />
          <Row k="Hours worked" v={day.work_minutes ? fmtMinutes(day.work_minutes) : "—"} />
          {day.total_break_minutes > 0 && <Row k="Break" v={fmtMinutes(day.total_break_minutes)} />}
          {day.late_minutes > 0 && <Row k="Late by" v={fmtMinutes(day.late_minutes)} />}
          {day.overtime_minutes > 0 && <Row k="Overtime" v={fmtMinutes(day.overtime_minutes)} />}
          {day.work_mode === "work_from_home" && <Row k="Work mode" v="Work from home" />}
          {day.leave_name && <Row k="Leave" v={`${day.leave_name}${day.leave_half_day ? " (half day)" : ""}`} />}
          {day.is_holiday && day.holiday_name && <Row k="Holiday" v={day.holiday_name} />}
        </div>
        {((day.staff_reason && !canRequest) || day.early_leave_reason || day.excused || day.corrected) && (
          <div className="space-y-1.5 border-t border-gray-100 pt-2 text-xs">
            {/* Staff don't see their own reason here; HR looking at someone's calendar does. */}
            {day.staff_reason && !canRequest && <p><span className="text-gray-500">Reason given: </span><span className="text-gray-800">{day.staff_reason}</span></p>}
            {day.early_leave_reason && <p><span className="text-gray-500">Early leave reason: </span><span className="text-gray-800">{day.early_leave_reason}</span></p>}
            {day.excused && <p className="text-emerald-700"><span className="font-medium">Present · Excused</span>{day.excuse_reason ? `: ${day.excuse_reason}` : ""}</p>}
            {day.corrected && <p className="text-indigo-700 font-medium">{canRequest ? "Corrected" : "Corrected by HR"}</p>}
          </div>
        )}
        {corrections.length > 0 && (
          <div className="space-y-1 border-t border-gray-100 pt-2">
            <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Correction requests</p>
            {corrections.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-gray-700">{CORRECTION_FIELD_LABELS[c.field] ?? c.field}: {fmtCorrectionValue(c.field, c.new_value)}</span>
                <Badge className={cn("text-[10px]", CORRECTION_STATUS_STYLE[c.status] ?? "bg-gray-100 text-gray-600")}>{c.status}</Badge>
              </div>
            ))}
          </div>
        )}
        {canRequest && (
          <div className="border-t border-gray-100 pt-2">
            <Button size="sm" variant="outline" className="h-8 w-full gap-2" disabled={quotaUsed} onClick={() => { setOpen(false); onRequest(); }}>
              <ClipboardEdit className="h-3.5 w-3.5" />{quotaUsed ? "Correction used this cycle" : "Request correction"}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ── Shared analytics widgets (KPI cards, charts) ─────────────────────────────

function KpiCard({ label, value, color }: { label: string; value: string | number; color: string }) {
  return (
    <div className={cn("rounded-xl p-4", color)}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="text-2xl font-bold mt-1">{value}</p>
    </div>
  );
}

function AttendanceTrendChart({ data }: { data: DailyTrendPoint[] }) {
  const chartData = data.map((d) => ({ ...d, day: String(Number(d.date.split("-")[2])) }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
        <XAxis dataKey="day" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="present" stackId="a" fill={STATUS_CHART_COLORS.present} name="Present" />
        <Bar dataKey="late" stackId="a" fill={STATUS_CHART_COLORS.late} name="Late" />
        <Bar dataKey="half_day" stackId="a" fill={STATUS_CHART_COLORS.half_day} name="Half Day" />
        <Bar dataKey="work_from_home" stackId="a" fill={STATUS_CHART_COLORS.work_from_home} name="WFH" />
        <Bar dataKey="on_leave" stackId="a" fill={STATUS_CHART_COLORS.on_leave} name="On Leave" />
        <Bar dataKey="absent" stackId="a" fill={STATUS_CHART_COLORS.absent} name="Absent" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function DepartmentBreakdownChart({ data }: { data: DepartmentBreakdown[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(140, data.length * 44)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }} barCategoryGap="30%">
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
        <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${v}%`} />
        <YAxis type="category" dataKey="department_name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={96} />
        <Tooltip formatter={(v) => [`${v}%`, "Attendance"]} />
        <Bar dataKey="attendance_percentage" fill="#6366f1" radius={[0, 4, 4, 0]} name="Attendance %" />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Dashboard Tab (HR Attendance Dashboard + Analytics) ──────────────────────

function DashboardTab() {
  const [month, setMonth] = useState(currentISTMonth());
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [departmentId, setDepartmentId] = useState<string>("all");
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.from("hr_departments").select("id, name").order("name");
      setDepartments(data ?? []);
    })();
  }, []);

  const load = useCallback(async (silent?: unknown) => {
    if (silent !== true) setLoading(true); // live refreshes stay quiet
    try {
      const params = new URLSearchParams({ year: String(month.year), month: String(month.month) });
      if (departmentId !== "all") params.set("department_id", departmentId);
      const res = await fetch(`/api/hrms/attendance/analytics?${params}`);
      const json = await res.json();
      if (res.ok) setData(json);
      else toast.error(json.error ?? "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, [month, departmentId]);

  useEffect(() => { load(); }, [load]);
  useHrmsLive(() => load(true));

  const cur = currentISTMonth();
  const isCurrentMonth = month.year === cur.year && month.month === cur.month;

  function exportTrendCSV() {
    if (!data) return;
    downloadCSV(
      `attendance-trend-${data.year}-${pad(data.month)}.csv`,
      ["Date", "Present", "Late", "Half Day", "Absent", "On Leave", "WFH", "Holiday", "Weekend"],
      data.daily_trend.map((d) => [d.date, d.present, d.late, d.half_day, d.absent, d.on_leave, d.work_from_home, d.holiday, d.weekend])
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month - 2, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="font-semibold text-gray-900 w-28 text-center">{MONTHS[month.month - 1]} {month.year}</span>
          <Button variant="outline" size="icon" disabled={isCurrentMonth} onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Select value={departmentId} onValueChange={setDepartmentId}>
            <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Departments</SelectItem>
              {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" className="gap-2" onClick={exportTrendCSV} disabled={!data || loading}>
            <Download className="h-4 w-4" />Export CSV
          </Button>
        </div>
      </div>

      {loading || !data ? (
        <div className="h-96 bg-gray-100 rounded-xl animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <KpiCard label="Avg Attendance" value={`${data.summary.avg_attendance_percentage}%`} color="text-indigo-700 bg-indigo-50" />
            <KpiCard label="Present" value={data.summary.total_present} color="text-green-700 bg-green-50" />
            <KpiCard label="Late" value={data.summary.total_late} color="text-yellow-700 bg-yellow-50" />
            <KpiCard label="Half Day" value={data.summary.total_half_day} color="text-orange-700 bg-orange-50" />
            <KpiCard label="Absent" value={data.summary.total_absent} color="text-red-700 bg-red-50" />
            <KpiCard label="On Leave" value={data.summary.total_on_leave} color="text-blue-700 bg-blue-50" />
            <KpiCard label="Work From Home" value={data.summary.total_work_from_home} color="text-purple-700 bg-purple-50" />
            <KpiCard label="Overtime" value={fmtMinutes(data.summary.total_overtime_minutes)} color="text-gray-700 bg-gray-100" />
          </div>

          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5" />Daily Attendance Trend
            </p>
            {data.daily_trend.length === 0 ? (
              <p className="text-center py-12 text-gray-400 text-sm">No attendance data for this month yet</p>
            ) : (
              <AttendanceTrendChart data={data.daily_trend} />
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white rounded-xl border border-gray-100 p-4">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Department-wise Attendance</p>
              {data.department_breakdown.length === 0 ? (
                <p className="text-center py-12 text-gray-400 text-sm">No department data available</p>
              ) : (
                <DepartmentBreakdownChart data={data.department_breakdown} />
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-100 p-4">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <ListChecks className="h-3.5 w-3.5" />Top Latecomers
              </p>
              {data.top_latecomers.length === 0 ? (
                <p className="text-center py-8 text-gray-400 text-sm">No late check-ins this month</p>
              ) : (
                <div className="space-y-3">
                  {data.top_latecomers.map((l, i) => (
                    <div key={l.employee.id} className="flex items-center gap-3">
                      <span className="text-xs font-semibold text-gray-400 w-4">{i + 1}</span>
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={l.employee.profile?.avatar_url ?? undefined} />
                        <AvatarFallback className="text-xs bg-yellow-100 text-yellow-700">{initials(l.employee.profile?.full_name ?? "?")}</AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-gray-900 text-sm truncate">{l.employee.profile?.full_name ?? "—"}</p>
                        <p className="text-xs text-gray-400">{l.late_count} late {l.late_count === 1 ? "day" : "days"}</p>
                      </div>
                      <span className="text-xs font-medium text-yellow-700 bg-yellow-50 px-2 py-1 rounded-full whitespace-nowrap">{fmtMinutes(l.total_late_minutes)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Team Tab ────────────────────────────────────────────────────────────────

// ── Team Monthly Summary (Team Attendance Dashboard for team_lead) ──────────

function TeamMonthlySummary() {
  const [month, setMonth] = useState(currentISTMonth());
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent?: unknown) => {
    if (silent !== true) setLoading(true); // live refreshes stay quiet
    try {
      const res = await fetch(`/api/hrms/attendance/analytics?year=${month.year}&month=${month.month}`);
      const json = await res.json();
      if (res.ok) setData(json);
      else toast.error(json.error ?? "Failed to load monthly summary");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { load(); }, [load]);
  useHrmsLive(() => load(true));

  const cur = currentISTMonth();
  const isCurrentMonth = month.year === cur.year && month.month === cur.month;

  function exportCSV() {
    if (!data) return;
    downloadCSV(
      `team-attendance-${data.year}-${pad(data.month)}.csv`,
      ["Employee", "Employee Code", "Present", "Late", "Half Day", "Absent", "On Leave", "WFH", "Attendance %"],
      data.reports.map((r) => [
        r.employee.profile?.full_name ?? "—",
        r.employee.employee_code,
        r.counts.present ?? 0,
        r.counts.late ?? 0,
        r.counts.half_day ?? 0,
        r.counts.absent ?? 0,
        r.counts.on_leave ?? 0,
        r.counts.work_from_home ?? 0,
        r.attendance_percentage,
      ])
    );
  }

  return (
    <div className="space-y-4 pt-2 border-t border-gray-100">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Team Monthly Summary</h3>
          <p className="text-xs text-gray-400">Attendance trends and per-member breakdown for your team</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month - 2, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="font-semibold text-gray-900 w-28 text-center">{MONTHS[month.month - 1]} {month.year}</span>
          <Button variant="outline" size="icon" disabled={isCurrentMonth} onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" className="gap-2" onClick={exportCSV} disabled={!data || loading}>
            <Download className="h-4 w-4" />Export CSV
          </Button>
        </div>
      </div>

      {loading || !data ? (
        <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <KpiCard label="Avg Attendance" value={`${data.summary.avg_attendance_percentage}%`} color="text-indigo-700 bg-indigo-50" />
            <KpiCard label="Late Instances" value={data.summary.total_late} color="text-yellow-700 bg-yellow-50" />
            <KpiCard label="Absences" value={data.summary.total_absent} color="text-red-700 bg-red-50" />
            <KpiCard label="WFH Days" value={data.summary.total_work_from_home} color="text-purple-700 bg-purple-50" />
          </div>

          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Daily Attendance Trend</p>
            <AttendanceTrendChart data={data.daily_trend} />
          </div>

          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Employee</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Present</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Late</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Absent</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Attendance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reports.length === 0 ? (
                    <tr><td colSpan={5} className="text-center py-8 text-gray-400">No team members found</td></tr>
                  ) : (
                    data.reports.map((r) => (
                      <tr key={r.employee.id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8">
                              <AvatarImage src={r.employee.profile?.avatar_url ?? undefined} />
                              <AvatarFallback className="text-xs bg-indigo-100 text-indigo-700">{initials(r.employee.profile?.full_name ?? "?")}</AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="font-medium text-gray-900">{r.employee.profile?.full_name ?? "—"}</p>
                              <p className="text-xs text-gray-400">{r.employee.employee_code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center text-green-700 font-medium">{r.counts.present ?? 0}</td>
                        <td className="px-3 py-3 text-center text-yellow-700 font-medium">{r.counts.late ?? 0}</td>
                        <td className="px-3 py-3 text-center text-red-700 font-medium hidden sm:table-cell">{r.counts.absent ?? 0}</td>
                        <td className="px-4 py-3 min-w-[120px]">
                          <div className="flex items-center gap-2">
                            <Progress value={r.attendance_percentage} className="h-2 flex-1" />
                            <span className="text-xs font-medium text-gray-600 w-12 text-right">{r.attendance_percentage}%</span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Corrections Tab (HR: approve/reject; Team Lead: read-only) ──────────────

function CorrectionsTab({ isHRLevel,target }: { isHRLevel: boolean; target:string|null }) {
  const [corrections, setCorrections] = useState<AttendanceCorrection[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("pending");
  const [reviewTarget, setReviewTarget] = useState<{ correction: AttendanceCorrection; action: "approve" | "reject" } | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (silent?: unknown) => {
    if (silent !== true) setLoading(true); // live refreshes stay quiet
    try {
      const res = await fetch(`/api/hrms/attendance/corrections?status=${statusFilter}${target?"&employee_id="+encodeURIComponent(target):""}`);
      const json = await res.json();
      if (res.ok) setCorrections(json.corrections ?? []);
      else toast.error(json.error ?? "Failed to load corrections");
    } finally {
      setLoading(false);
    }
  }, [statusFilter,target]);

  useEffect(() => { load(); }, [load]);
  useHrmsLive(() => load(true));

  async function submitReview() {
    if (!reviewTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/hrms/attendance/corrections/${reviewTarget.correction.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: reviewTarget.action, review_note: note || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to update request");
      toast.success(reviewTarget.action === "approve" ? "Correction approved" : "Correction rejected");
      setReviewTarget(null);
      setNote("");
      load();
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {target && <div className="flex items-center gap-3 text-sm"><Link className="text-purple-700 underline" href={"/dashboard/hrms/employees/"+target+"?tab=attendance"}>Back to employee</Link><a className="underline" href="/dashboard/hrms/attendance?tab=corrections">All employees</a></div>}
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Date</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Employee</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Field</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden md:table-cell">Change</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden lg:table-cell">Reason</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Status</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i} className="border-b border-gray-50">
                    {[...Array(7)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse" /></td>)}
                  </tr>
                ))
              ) : corrections.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-12 text-gray-400">No correction requests found</td></tr>
              ) : (
                corrections.map((c) => {
                  const profile = c.hr_employees?.profiles;
                  return (
                    <tr key={c.id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{c.date}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Avatar className="h-7 w-7">
                            <AvatarImage src={profile?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-[10px]">{initials(profile?.full_name ?? "?")}</AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="font-medium text-gray-900">{isHRLevel ? <Link className="hover:underline" href={"/dashboard/hrms/employees/"+c.employee_id+"?tab=attendance"}>{profile?.full_name ?? c.hr_employees?.full_name ?? c.hr_employees?.employee_code}</Link> : profile?.full_name ?? c.hr_employees?.full_name ?? "—"}</p>
                            <p className="text-xs text-gray-400">{c.hr_employees?.employee_code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{CORRECTION_FIELD_LABELS[c.field] ?? c.field}</td>
                      <td className="px-4 py-3 hidden md:table-cell text-gray-500">
                        {fmtCorrectionValue(c.field, c.old_value)} → {fmtCorrectionValue(c.field, c.new_value)}
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-gray-500 max-w-[240px] truncate" title={c.reason}>{c.reason}</td>
                      <td className="px-4 py-3">
                        <Badge className={cn("text-[10px]", CORRECTION_STATUS_STYLE[c.status] ?? "bg-gray-100 text-gray-600")}>{c.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {c.status === "pending" && isHRLevel ? (
                          <div className="flex justify-end gap-1.5">
                            <Button variant="outline" size="sm" className="h-7" onClick={() => setReviewTarget({ correction: c, action: "approve" })}>Approve</Button>
                            <Button variant="ghost" size="sm" className="h-7 text-red-500" onClick={() => setReviewTarget({ correction: c, action: "reject" })}>Reject</Button>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">{c.review_note ?? "—"}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={!!reviewTarget} onOpenChange={(o) => { if (!o) { setReviewTarget(null); setNote(""); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{reviewTarget?.action === "approve" ? "Approve Correction" : "Reject Correction"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {reviewTarget && (
              <div className="text-sm text-gray-600 space-y-1">
                <p>
                  <span className="font-medium text-gray-900">{(reviewTarget.correction.hr_employees?.profiles?.full_name ?? reviewTarget.correction.hr_employees?.full_name) ?? "—"}</span>
                  {" "}— {CORRECTION_FIELD_LABELS[reviewTarget.correction.field]} on {reviewTarget.correction.date}
                </p>
                <p className="text-gray-500">
                  {fmtCorrectionValue(reviewTarget.correction.field, reviewTarget.correction.old_value)} → {fmtCorrectionValue(reviewTarget.correction.field, reviewTarget.correction.new_value)}
                </p>
                <p className="text-gray-400 italic">&ldquo;{reviewTarget.correction.reason}&rdquo;</p>
              </div>
            )}
            <div>
              <Label>Note (optional)</Label>
              <Textarea placeholder="Add a note about this decision" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewTarget(null)}>Cancel</Button>
            <Button onClick={submitReview} disabled={saving}>{saving ? "Saving…" : "Confirm"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Reports Tab ─────────────────────────────────────────────────────────────

function ReportsTab() {
  const [month, setMonth] = useState(currentISTMonth());
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [departmentId, setDepartmentId] = useState<string>("all");
  const [view, setView] = useState<"summary" | "compliance" | "payroll">("summary");
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [complianceRecords, setComplianceRecords] = useState<ComplianceRecord[]>([]);
  const [payrollRows, setPayrollRows] = useState<PayrollRow[]>([]);
  const [payrollClosure, setPayrollClosure] = useState<{ status: string; processed_at: string | null }>({ status: "not_processed", processed_at: null });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.from("hr_departments").select("id, name").order("name");
      setDepartments(data ?? []);
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ year: String(month.year), month: String(month.month) });
      if (departmentId !== "all") params.set("department_id", departmentId);
      if (view === "summary") {
        const res = await fetch(`/api/hrms/attendance/reports?${params}`);
        const json = await res.json();
        if (res.ok) setReports(json.reports ?? []);
        else toast.error(json.error ?? "Failed to load report");
      } else if (view === "compliance") {
        const res = await fetch(`/api/hrms/attendance/analytics?${params}`);
        const json = await res.json();
        if (res.ok) setComplianceRecords(json.compliance_records ?? []);
        else toast.error(json.error ?? "Failed to load compliance report");
      } else {
        const res = await fetch(`/api/hrms/attendance/payroll-export?${params}`);
        const json = await res.json();
        if (res.ok) {
          setPayrollRows(json.rows ?? []);
          setPayrollClosure({ status: json.closure_status, processed_at: json.processed_at });
        } else toast.error(json.error ?? "Failed to load payroll data");
      }
    } finally {
      setLoading(false);
    }
  }, [month, departmentId, view]);

  useEffect(() => { load(); }, [load]);

  const cur = currentISTMonth();
  const isCurrentMonth = month.year === cur.year && month.month === cur.month;

  function exportCSV() {
    if (view === "summary") {
      downloadCSV(
        `attendance-summary-${month.year}-${pad(month.month)}.csv`,
        ["Employee", "Employee Code", "Department", "Present", "Late", "Half Day", "Absent", "On Leave", "WFH", "OT (mins)", "Attendance %", "Present Days", "Working Days"],
        reports.map((r) => [
          r.employee.profile?.full_name ?? "—",
          r.employee.employee_code,
          r.employee.department?.name ?? "",
          r.counts.present ?? 0,
          r.counts.late ?? 0,
          r.counts.half_day ?? 0,
          r.counts.absent ?? 0,
          r.counts.on_leave ?? 0,
          r.counts.work_from_home ?? 0,
          r.total_overtime_minutes,
          r.attendance_percentage,
          r.present_days,
          r.working_days,
        ])
      );
    } else if (view === "compliance") {
      downloadCSV(
        `attendance-compliance-${month.year}-${pad(month.month)}.csv`,
        ["Date", "Employee", "Employee Code", "Status", "Late Minutes", "Regularized"],
        complianceRecords.map((c) => [
          c.date,
          c.employee.profile?.full_name ?? "—",
          c.employee.employee_code,
          STATUS_CONFIG[c.status]?.label ?? c.status,
          c.late_minutes,
          c.is_regularized ? "Yes" : "No",
        ])
      );
    } else {
      downloadCSV(
        `attendance-payroll-${month.year}-${pad(month.month)}.csv`,
        ["Employee", "Employee Code", "Department", "Working Days", "Present Days", "Paid Leave", "Unpaid Leave", "Half Days", "Late Count", "LOP Days", "Payable Days", "OT Hours", "Attendance %"],
        payrollRows.map((r) => [
          r.employee.profile?.full_name ?? "—",
          r.employee.employee_code,
          r.employee.department?.name ?? "",
          r.working_days,
          r.present_days,
          r.paid_leave_days,
          r.unpaid_leave_days,
          r.half_day_count,
          r.late_count,
          r.lop_days,
          r.payable_days,
          r.overtime_hours,
          r.attendance_percentage,
        ])
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month - 2, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="font-semibold text-gray-900 w-28 text-center">{MONTHS[month.month - 1]} {month.year}</span>
          <Button variant="outline" size="icon" disabled={isCurrentMonth} onClick={() => setMonth((m) => {
            const d = new Date(m.year, m.month, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1 };
          })}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
            <button
              type="button"
              onClick={() => setView("summary")}
              className={cn("px-3 py-1.5 text-xs font-medium rounded-md transition-colors", view === "summary" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700")}
            >
              Summary
            </button>
            <button
              type="button"
              onClick={() => setView("compliance")}
              className={cn("px-3 py-1.5 text-xs font-medium rounded-md transition-colors", view === "compliance" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700")}
            >
              Late &amp; Absence Detail
            </button>
            <button
              type="button"
              onClick={() => setView("payroll")}
              className={cn("px-3 py-1.5 text-xs font-medium rounded-md transition-colors", view === "payroll" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700")}
            >
              Payroll
            </button>
          </div>
          <Select value={departmentId} onValueChange={setDepartmentId}>
            <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Departments</SelectItem>
              {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={exportCSV}
            disabled={loading || (view === "summary" ? reports.length === 0 : view === "compliance" ? complianceRecords.length === 0 : payrollRows.length === 0)}
          >
            <Download className="h-4 w-4" />Export CSV
          </Button>
        </div>
      </div>

      {view === "summary" ? (
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Employee</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Present</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Late</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Half Day</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Absent</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">On Leave</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden md:table-cell">OT Hrs</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Attendance</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(6)].map((_, i) => (
                    <tr key={i} className="border-b border-gray-50">
                      {[...Array(8)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse" /></td>)}
                    </tr>
                  ))
                ) : reports.length === 0 ? (
                  <tr><td colSpan={8} className="text-center py-12 text-gray-400">No employees found</td></tr>
                ) : (
                  reports.map((r) => (
                    <tr key={r.employee.id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={r.employee.profile?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-xs bg-indigo-100 text-indigo-700">
                              {initials(r.employee.profile?.full_name ?? "?")}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="font-medium text-gray-900">{r.employee.profile?.full_name ?? "—"}</p>
                            <p className="text-xs text-gray-400">{r.employee.department?.name ?? r.employee.designation ?? ""}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center text-green-700 font-medium">{r.counts.present ?? 0}</td>
                      <td className="px-3 py-3 text-center text-yellow-700 font-medium">{r.counts.late ?? 0}</td>
                      <td className="px-3 py-3 text-center text-orange-700 font-medium hidden sm:table-cell">{r.counts.half_day ?? 0}</td>
                      <td className="px-3 py-3 text-center text-red-700 font-medium">{r.counts.absent ?? 0}</td>
                      <td className="px-3 py-3 text-center text-blue-700 font-medium hidden sm:table-cell">{r.counts.on_leave ?? 0}</td>
                      <td className="px-3 py-3 text-center text-indigo-700 font-medium hidden md:table-cell">{fmtMinutes(r.total_overtime_minutes)}</td>
                      <td className="px-4 py-3 min-w-[120px]">
                        <div className="flex items-center gap-2">
                          <Progress value={r.attendance_percentage} className="h-2 flex-1" />
                          <span className="text-xs font-medium text-gray-600 w-12 text-right">{r.attendance_percentage}%</span>
                        </div>
                        <p className="text-[10px] text-gray-400 mt-0.5">{r.present_days}/{r.working_days} days</p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : view === "compliance" ? (
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Date</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Employee</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Status</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Late By</th>
                  <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Regularized</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(6)].map((_, i) => (
                    <tr key={i} className="border-b border-gray-50">
                      {[...Array(5)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse" /></td>)}
                    </tr>
                  ))
                ) : complianceRecords.length === 0 ? (
                  <tr><td colSpan={5} className="text-center py-12 text-gray-400">No late, half-day or absence records this month</td></tr>
                ) : (
                  complianceRecords.map((c, i) => {
                    const cfg = STATUS_CONFIG[c.status];
                    return (
                      <tr key={`${c.employee.id}-${c.date}-${i}`} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-3 text-gray-600">{new Date(c.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar className="h-7 w-7">
                              <AvatarImage src={c.employee.profile?.avatar_url ?? undefined} />
                              <AvatarFallback className="text-xs bg-indigo-100 text-indigo-700">{initials(c.employee.profile?.full_name ?? "?")}</AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="font-medium text-gray-900">{c.employee.profile?.full_name ?? "—"}</p>
                              <p className="text-xs text-gray-400">{c.employee.employee_code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {cfg && (
                            <span className={cn("inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium", cfg.color)}>
                              {cfg.icon}{cfg.label}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center text-gray-600">{c.late_minutes > 0 ? fmtMinutes(c.late_minutes) : "—"}</td>
                        <td className="px-3 py-3 text-center">
                          {c.is_regularized ? (
                            <span className="text-green-600"><CheckCircle2 className="h-4 w-4 inline" /></span>
                          ) : (
                            <span className="text-gray-300"><XCircle className="h-4 w-4 inline" /></span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className={cn(
            "rounded-xl border p-4 text-sm flex items-center justify-between gap-3 flex-wrap",
            payrollClosure.status === "closed" ? "bg-green-50 border-green-100 text-green-800" : "bg-amber-50 border-amber-100 text-amber-800"
          )}>
            <span>
              {payrollClosure.status === "closed"
                ? `This month is closed for payroll${payrollClosure.processed_at ? ` (processed ${new Date(payrollClosure.processed_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })})` : ""}.`
                : "This month hasn't been closed for payroll yet — figures below are a live preview and may change."}
            </span>
            <Link href="/dashboard/hrms/attendance/automation" className="underline font-medium whitespace-nowrap">
              Open Monthly Processing
            </Link>
          </div>

          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Employee</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Working Days</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Present</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Paid Leave</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden sm:table-cell">Unpaid Leave</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden md:table-cell">Half Days</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">LOP Days</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide">Payable Days</th>
                    <th className="text-center px-3 py-3 text-xs font-medium text-gray-500 uppercase tracking-wide hidden md:table-cell">OT Hrs</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [...Array(6)].map((_, i) => (
                      <tr key={i} className="border-b border-gray-50">
                        {[...Array(9)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse" /></td>)}
                      </tr>
                    ))
                  ) : payrollRows.length === 0 ? (
                    <tr><td colSpan={9} className="text-center py-12 text-gray-400">No employees found</td></tr>
                  ) : (
                    payrollRows.map((r) => (
                      <tr key={r.employee.id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8">
                              <AvatarImage src={r.employee.profile?.avatar_url ?? undefined} />
                              <AvatarFallback className="text-xs bg-indigo-100 text-indigo-700">
                                {initials(r.employee.profile?.full_name ?? "?")}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="font-medium text-gray-900">{r.employee.profile?.full_name ?? "—"}</p>
                              <p className="text-xs text-gray-400">{r.employee.employee_code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center text-gray-700">{r.working_days}</td>
                        <td className="px-3 py-3 text-center text-green-700 font-medium">{r.present_days}</td>
                        <td className="px-3 py-3 text-center text-blue-700 font-medium hidden sm:table-cell">{r.paid_leave_days}</td>
                        <td className="px-3 py-3 text-center text-red-600 font-medium hidden sm:table-cell">{r.unpaid_leave_days}</td>
                        <td className="px-3 py-3 text-center text-orange-700 font-medium hidden md:table-cell">{r.half_day_count}</td>
                        <td className="px-3 py-3 text-center text-red-700 font-medium">{r.lop_days}</td>
                        <td className="px-3 py-3 text-center text-gray-900 font-semibold">{r.payable_days}</td>
                        <td className="px-3 py-3 text-center text-indigo-700 font-medium hidden md:table-cell">{r.overtime_hours || "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
