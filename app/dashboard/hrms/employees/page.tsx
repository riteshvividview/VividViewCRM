"use client";
import { IntakeNotice } from "@/components/hrms/intake";
import { DepartureDialog } from "@/components/hrms/departure-dialog";

import { useEffect, useState } from "react";
import { SortSelect } from "@/components/shared/sort-select";
import { sortPeople, type SortKey } from "@/lib/sort-people";
import Link from "next/link";
import {
  Search, UserPlus, Building2, MoreHorizontal, Eye, Trash2, Pencil,
} from "@/components/shared/fa-icons";
import { EmployeeEditDialog } from "@/components/hrms/employee-edit-dialog";
import { StageBadge, StatusChange, probationOverdue, type StatusEmployee } from "@/components/hrms/status-change";
import { STAGES, stageOf } from "@/lib/hrms/stages";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Employee {
  id: string;
  employee_code: string;
  designation: string;
  employment_type: string;
  in_probation?: boolean | null;
  probation_end_date?: string | null;
  status: string;
  date_of_joining: string;
  user_id: string | null;
  hr_departments: { name: string } | null;
  full_name?: string | null; profiles: { full_name: string; avatar_url: string | null } | null;
}

const STATUS_COLORS: Record<string, string> = {
  active:     "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  on_notice:  "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  inactive:   "bg-muted text-muted-foreground",
  terminated: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};


function initials(name: string) {
  return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  // Working people first: the CEO mostly looks for someone who is here now.
  const [statusFilter, setStatusFilter] = useState("active");
  const [stageFilter, setStageFilter] = useState("all");
  const [isCeo, setIsCeo] = useState(false);
  const [statusEmp, setStatusEmp] = useState<StatusEmployee | null>(null);
  const [deptFilter, setDeptFilter] = useState("all");
  const [sort, setSort] = useState<SortKey>("joined_new");
  const [removeTarget, setRemoveTarget] = useState<Employee | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [editEmp, setEditEmp] = useState<Record<string, any> | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  async function openEdit(id: string) {
    const res = await fetch(`/api/hrms/employees/${id}`);
    const json = await res.json();
    if (!res.ok) { toast.error(json.error ?? "Failed to load employee"); return; }
    setEditEmp(json.employee);
  }

  async function openStatus(id: string) {
    const res = await fetch(`/api/hrms/employees/${id}`);
    const json = await res.json();
    if (!res.ok) { toast.error(json.error ?? "Failed to load employee"); return; }
    setStatusEmp(json.employee);
  }

  useEffect(() => {
    async function load() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: profile } = await supabase
        .from("profiles").select("workspace_id, role").eq("user_id", user.id).single();
      setIsCeo(profile?.role === "super_admin");
      if (!profile?.workspace_id) { setLoading(false); return; }

      const [empRes, deptRes] = await Promise.all([
        supabase.from("hr_employees")
          .select("id, employee_code, designation, employment_type, status, date_of_joining, user_id, hr_departments!department_id(name), full_name, profiles(full_name, avatar_url)")
          .eq("workspace_id", profile.workspace_id)
          .order("date_of_joining", { ascending: false }),
        supabase.from("hr_departments")
          .select("id, name").eq("workspace_id", profile.workspace_id),
      ]);

      if (empRes.error) {
        console.error("Employees fetch error:", empRes.error);
        toast.error("Failed to load employees: " + empRes.error.message);
      }

      // Probation fields come from the server (not readable from the browser).
      const prob = await fetch("/api/hrms/employees", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).catch(() => ({ items: [] }));
      const byId = new Map<string, { in_probation: boolean | null; probation_end_date: string | null }>((prob.items ?? []).map((x: { id: string; in_probation: boolean | null; probation_end_date: string | null }) => [x.id, x]));
      setEmployees(((empRes.data ?? []) as unknown as Employee[]).map((e) => ({ ...e, ...(byId.get(e.id) ?? {}) })));
      setDepartments(deptRes.data ?? []);
      setLoading(false);
    }
    load();
  }, [reloadKey]);

  const filtered = sortPeople(employees.filter((e) => {
    const name = (e?.profiles?.full_name ?? e?.full_name)?.toLowerCase() ?? "";
    const code = e.employee_code.toLowerCase();
    const des  = e.designation.toLowerCase();
    const q    = search.toLowerCase();
    if (search && !name.includes(q) && !code.includes(q) && !des.includes(q)) return false;
    if (statusFilter === "probation_due" ? !probationOverdue(e) : statusFilter !== "all" && e.status !== statusFilter) return false;
    if (stageFilter !== "all" && stageOf(e) !== stageFilter) return false;
    if (deptFilter !== "all" && e.hr_departments?.name !== deptFilter) return false;
    return true;
  }), sort, { code: (e) => e.employee_code, name: (e) => e?.profiles?.full_name ?? e?.full_name, joined: (e) => e.date_of_joining });

  const skeletonRows = [...Array(6)];
  const count = (f: (e: Employee) => boolean) => employees.filter(f).length;
  const dueCount = count(probationOverdue);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employees"
        subtitle={`${employees.length} total`}
        actions={
          <Button asChild size="sm" className="bg-purple-700 hover:bg-purple-800 text-white">
            <Link href="/dashboard/hrms/employees/new">
              <UserPlus className="h-4 w-4" />
              <span className="hidden sm:inline ml-1.5">Add Employee</span>
            </Link>
          </Button>
        }
      />

      <IntakeNotice />
      {isCeo && dueCount > 0 && statusFilter !== "probation_due" && (
        <button onClick={() => { setStatusFilter("probation_due"); setStageFilter("all"); }}
          className="block w-full text-left rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">
          {dueCount} {dueCount === 1 ? "person's" : "people's"} probation has ended: make them permanent or extend it →
        </button>
      )}
      {(statusFilter !== "all" || stageFilter !== "all") && (
        <p className="text-xs text-muted-foreground -mt-2">
          Showing {filtered.length} of {employees.length}.{" "}
          <button className="text-purple-700 underline" onClick={() => { setStatusFilter("all"); setStageFilter("all"); }}>Show everyone</button>
        </p>
      )}
      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search name, code, role…"
            className="pl-9 h-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[130px] h-10"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status ({employees.length})</SelectItem>
            <SelectItem value="active">Active ({count((e) => e.status === "active")})</SelectItem>
            <SelectItem value="on_notice">On Notice ({count((e) => e.status === "on_notice")})</SelectItem>
            <SelectItem value="inactive">Inactive ({count((e) => e.status === "inactive")})</SelectItem>
            <SelectItem value="terminated">Left ({count((e) => e.status === "terminated")})</SelectItem>
            {dueCount > 0 && <SelectItem value="probation_due">Probation ended ({dueCount})</SelectItem>}
          </SelectContent>
        </Select>
        <Select value={stageFilter} onValueChange={setStageFilter}>
          <SelectTrigger className="w-[190px] h-10"><SelectValue placeholder="Type" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {STAGES.map((st) => <SelectItem key={st.value} value={st.value}>{st.label} ({count((e) => stageOf(e) === st.value && (statusFilter === "all" || e.status === statusFilter || statusFilter === "probation_due"))})</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={deptFilter} onValueChange={setDeptFilter}>
          <SelectTrigger className="w-[150px] h-10"><SelectValue placeholder="Department" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Departments</SelectItem>
            {departments.map((d) => <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <SortSelect value={sort} onChange={setSort} />
      </div>

      {/* ── Desktop table ── */}
      <div className="hidden md:block bg-card border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Employee</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Department</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden lg:table-cell">Type</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden lg:table-cell">Joined</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Status</th>
                <th className="px-4 py-3 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading
                ? skeletonRows.map((_, i) => (
                    <tr key={i}>
                      {[...Array(6)].map((_, j) => (
                        <td key={j} className="px-4 py-3">
                          <div className="h-4 bg-muted rounded animate-pulse" />
                        </td>
                      ))}
                    </tr>
                  ))
                : filtered.length === 0
                ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-muted-foreground">
                        No employees found
                      </td>
                    </tr>
                  )
                : filtered.map((emp) => (
                    <tr key={emp.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <Link href={`/dashboard/hrms/employees/${emp.id}`} className="flex items-center gap-3 group">
                          <Avatar className="h-9 w-9 shrink-0">
                            <AvatarImage src={emp.profiles?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-xs bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                              {initials((emp?.profiles?.full_name ?? emp?.full_name) ?? "?")}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="font-medium text-foreground group-hover:text-purple-600 transition-colors truncate">
                              {(emp?.profiles?.full_name ?? emp?.full_name) ?? "—"}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {emp.employee_code} · {emp.designation}
                            </p>
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                          <Building2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{emp.hr_departments?.name ?? "—"}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-sm">
                        <StageBadge e={emp} />
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-muted-foreground text-xs">
                        {new Date(emp.date_of_joining).toLocaleDateString("en-IN", {
                          day: "2-digit", month: "short", year: "numeric",
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium capitalize", STATUS_COLORS[emp.status] ?? "bg-muted text-muted-foreground")}>
                          {emp.status === "terminated" ? "left" : emp.status.replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link href={`/dashboard/hrms/employees/${emp.id}`}>
                                <Eye className="h-3.5 w-3.5 mr-2" />View Profile
                              </Link>
                            </DropdownMenuItem>
                            {isCeo && ["active","on_notice"].includes(emp.status) && <DropdownMenuItem onClick={() => openStatus(emp.id)}>Change status</DropdownMenuItem>}
                            {isCeo && ["active","on_notice"].includes(emp.status) && <DropdownMenuItem onClick={() => openStatus(emp.id)}>Change status</DropdownMenuItem>}
                    <DropdownMenuItem onClick={() => openEdit(emp.id)}>
                              <Pencil className="h-3.5 w-3.5 mr-2" />Edit details
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild><Link href={`/dashboard/hrms/employees/${emp.id}?tab=records`}>Employee records</Link></DropdownMenuItem>
                            <DropdownMenuItem asChild><Link href={`/dashboard/hrms/employees/${emp.id}?tab=exit`}>
                              {emp.status==="terminated" ? "Revive or rehire" : emp.status==="inactive" ? "Reactivate" : "Employment and exit"}
                            </Link></DropdownMenuItem>
                            {emp.status!=="terminated" && emp.status!=="on_notice" && (
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600"
                              onClick={() => setRemoveTarget(emp)}
                            >
                              <Trash2 className="h-3.5 w-3.5 mr-2" />Mark as left
                            </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
        {filtered.length > 0 && (
          <div className="px-4 py-3 border-t border-border text-xs text-muted-foreground">
            Showing {filtered.length} of {employees.length} employees
          </div>
        )}
      </div>

      {/* ── Mobile card view ── */}
      <div className="md:hidden space-y-2">
        {loading
          ? skeletonRows.map((_, i) => (
              <div key={i} className="h-20 bg-muted rounded-xl animate-pulse" />
            ))
          : filtered.length === 0
          ? (
              <div className="text-center py-12 text-muted-foreground text-sm">
                No employees found
              </div>
            )
          : filtered.map((emp) => (
              <div
                key={emp.id}
                className="flex items-center gap-3 bg-card border border-border rounded-xl p-4 hover:border-purple-200 dark:hover:border-purple-800 transition-colors"
              >
                <Link
                  href={`/dashboard/hrms/employees/${emp.id}`}
                  className="flex items-center gap-3 flex-1 min-w-0"
                >
                  <Avatar className="h-11 w-11 shrink-0">
                    <AvatarImage src={emp.profiles?.avatar_url ?? undefined} />
                    <AvatarFallback className="text-sm bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 font-semibold">
                      {initials((emp?.profiles?.full_name ?? emp?.full_name) ?? "?")}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground text-sm truncate">
                      {(emp?.profiles?.full_name ?? emp?.full_name) ?? "—"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {emp.designation} · {emp.hr_departments?.name ?? "—"}
                    </p>
                    <StageBadge e={emp} className="mt-1" />
                  </div>
                </Link>
                <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium capitalize shrink-0", STATUS_COLORS[emp.status] ?? "bg-muted text-muted-foreground")}>
                  {emp.status === "terminated" ? "left" : emp.status.replace("_", " ")}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link href={`/dashboard/hrms/employees/${emp.id}`}>
                        <Eye className="h-3.5 w-3.5 mr-2" />View Profile
                      </Link>
                    </DropdownMenuItem>
                    {isCeo && ["active","on_notice"].includes(emp.status) && <DropdownMenuItem onClick={() => openStatus(emp.id)}>Change status</DropdownMenuItem>}
                    <DropdownMenuItem onClick={() => openEdit(emp.id)}>
                      <Pencil className="h-3.5 w-3.5 mr-2" />Edit details
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild><Link href={`/dashboard/hrms/employees/${emp.id}?tab=records`}>Employee records</Link></DropdownMenuItem>
                    <DropdownMenuItem asChild><Link href={`/dashboard/hrms/employees/${emp.id}?tab=exit`}>
                      {emp.status==="terminated" ? "Revive or rehire" : emp.status==="inactive" ? "Reactivate" : "Employment and exit"}
                    </Link></DropdownMenuItem>
                    {emp.status!=="terminated" && emp.status!=="on_notice" && (
                    <DropdownMenuItem
                      className="text-red-600 focus:text-red-600"
                      onClick={() => setRemoveTarget(emp)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-2" />Mark as left
                    </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
      </div>

      {removeTarget && <DepartureDialog id={removeTarget.id} name={removeTarget.profiles?.full_name??removeTarget.full_name??"Employee"}
        close={()=>setRemoveTarget(null)} onSaved={()=>{setRemoveTarget(null);setReloadKey(k=>k+1)}} />}
      {statusEmp && <StatusChange employee={statusEmp} open onOpenChange={(v) => { if (!v) setStatusEmp(null); }} onDone={() => setReloadKey((k) => k + 1)} />}
      <EmployeeEditDialog
        employee={editEmp}
        open={!!editEmp}
        onOpenChange={(o) => !o && setEditEmp(null)}
        onSaved={() => setReloadKey((k) => k + 1)}
      />
    </div>
  );
}
