"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faSquareCheck, faCalendar, faNoteSticky, faUser, faFolderOpen } from "@fortawesome/free-regular-svg-icons";
import {
  faPlus, faCheck, faPalette, faTableList, faTableColumns, faEllipsis, faChevronLeft, faChevronRight, faPen, faBoxArchive, faTrashCan, faSpinner, faXmark, faLock, faClockRotateLeft,
} from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useTasksContext, type TasksSync } from "../context/tasks-context";
import { BordioKanban, type KanbanColumn } from "./bordio-kanban";
import { BordioTable } from "./bordio-table";
import { ProjectNotes } from "./project-notes";
import { FavoriteStar } from "./favorite-star";
import { BrandFiles } from "./brand-files";
import { BrandAssets } from "./brand-assets";
import { WeeklyPlanner } from "./weekly-planner";
import { TaskFilters, applyTaskFilters, EMPTY_FILTERS, type TaskFilterState } from "./task-filters";
import { AssigneePicker } from "./assignee-picker";
import { StatusIcon } from "./task-icons";
import type { BoardColumn, Task, TaskMember, TaskStatus } from "../types";
import { STATUS_CONFIG, TASK_COLORS, canBeAssigned } from "../types";
import { lockedStatus } from "../lib/columns";
import { initials } from "../lib/bordio";
import { cn } from "@/lib/utils";

type Tool = "tasks" | "files" | "assets" | "calendar" | "notes" | "members";
interface ProjectInfo { id: string; name: string; description: string | null; color: string | null; archived_at: string | null; owner_id: string | null; key: string | null }
interface ProjectMember extends TaskMember { role: "owner" | "admin" | "member" | "assigned"; email: string | null; disabled?: boolean }

const TOOLS: { id: Tool; label: string; icon: typeof faSquareCheck }[] = [
  { id: "tasks", label: "Tasks", icon: faSquareCheck },
  { id: "files", label: "Files", icon: faFolderOpen },
  { id: "assets", label: "Brand Assets", icon: faPalette },
  { id: "calendar", label: "Calendar", icon: faCalendar },
  { id: "notes", label: "Notes", icon: faNoteSticky },
  { id: "members", label: "Members", icon: faUser },
];

const ROLE_LABEL = { owner: "Brand owner", admin: "Brand admin", member: "Member", assigned: "Has tasks here" } as const;

export function ProjectView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const { tasks, projects, columnsOf, isLead, members, teams, types, refreshProjects, refreshTasks, openQuickAdd, openTask, openTaskById, updateTask } = useTasksContext();
  const [loaded, setProject] = useState<ProjectInfo | null>(null);
  // The brand and its columns are usually known already, so the board shows at once.
  const project = loaded ?? ((projects.find((p) => p.id === projectId) as ProjectInfo | undefined) ?? null);
  const [loadedColumns, setColumns] = useState<BoardColumn[] | null>(null);
  const columns = loadedColumns ?? columnsOf(projectId) ?? [];
  const [projectMembers, setProjectMembers] = useState<ProjectMember[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>((search.get("tool") as Tool) || "tasks");
  const [view, setView] = useState<"table" | "kanban">(search.get("view") === "table" ? "table" : "kanban");
  const [showTools, setShowTools] = useState(true);
  const [filters, setFilters] = useState<TaskFilterState>(EMPTY_FILTERS);
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/tasks/projects/${projectId}`);
    const json = await res.json();
    if (!res.ok) { setError(json.error ?? "Could not load brand"); return; }
    setProject(json.project);
    setColumns(json.columns ?? []);
    setProjectMembers(json.members ?? []);
    setCanManage(!!json.can_manage);
  }, [projectId]);
  // Read again when Members is opened, so new assignees are listed.
  const onMembers = tool === "members";
  useEffect(() => { load(); }, [load, onMembers]);

  // A link to another section of this same brand (e.g. "Brand assets" in a task) switches to it.
  const wantedTool = search.get("tool") as Tool | null;
  useEffect(() => { if (wantedTool && TOOLS.some((t) => t.id === wantedTool)) setTool(wantedTool); }, [wantedTool]);

  // Keep tool/view in the URL (shareable, survives refresh)
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    qs.set("tool", tool); if (tool === "tasks") qs.set("view", view); else qs.delete("view");
    window.history.replaceState(null, "", `${window.location.pathname}?${qs}`);
  }, [tool, view]);

  // The Brands tab shows every task of the brand, including other teams' tasks (view only).
  const [brandTasks, setBrandTasks] = useState<Task[] | null>(null);
  const [teamFilter, setTeamFilter] = useState("all");
  // Open tasks plus the last 30 days of completed ones; older ones as the list is scrolled.
  const [olderFrom, setOlderFrom] = useState(() => new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const showFrom = useCallback((d: string) => setOlderFrom((f) => (d < f ? d : f)), []);
  const [brandHasOlder, setBrandHasOlder] = useState(false);
  const base = `/api/tasks?project_id=${projectId}&scope=brand`;
  const loadBrandTasks = useCallback(async () => {
    const res = await fetch(`${base}&limit=1000&done_since=${olderFrom}`);
    if (!res.ok) return;
    const json = await res.json();
    setBrandTasks(json.items ?? []);
    setBrandHasOlder(!!json.older_closed);
  }, [base, olderFrom]);
  useEffect(() => { loadBrandTasks(); }, [loadBrandTasks]);

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  // Live: re-read only the tasks someone changed (or everything after a big change).
  useEffect(() => {
    const onSync = async (e: Event) => {
      const d = (e as CustomEvent<TasksSync>).detail;
      if (!d || d.full) { load(); loadBrandTasks(); return; }
      // Copies the app has just read (or this tab changed) are used as they are; only
      // other teams' tasks, which the app's own list doesn't hold, are fetched here.
      const mine = tasksRef.current.filter((t) => d.own?.includes(t.id));
      const have = [...(d.items ?? []), ...mine];
      const changed = [...(d.ids ?? []), ...(d.own ?? [])];
      const gone = new Set(isLead ? d.ids ?? [] : []);
      const missing = changed.filter((id) => !gone.has(id) && !have.some((t) => t.id === id));
      let items: Task[] = have.filter((t) => t.project_id === projectId);
      if (missing.length) {
        const res = await fetch(`${base}&ids=${missing.join(",")}&limit=50`);
        if (!res.ok) return;
        items = [...items, ...((await res.json()).items ?? [])];
      }
      const fresh = new Map(items.map((t) => [t.id, t]));
      setBrandTasks((prev) => {
        if (!prev) return prev;
        const kept = prev.filter((t) => !changed.includes(t.id) || fresh.has(t.id)).map((t) => fresh.get(t.id) ?? t);
        return [...kept, ...items.filter((t) => !prev.some((p) => p.id === t.id))];
      });
    };
    window.addEventListener("tasks:sync", onSync);
    return () => window.removeEventListener("tasks:sync", onSync);
  }, [base, loadBrandTasks, load, isLead, projectId]);

  const loadOlderBrandClosed = useCallback(async () => {
    const shown = (brandTasks ?? []).filter((t) => t.status === "done" && t.completed_at).map((t) => t.completed_at as string).sort();
    const before = shown[0] ?? `${olderFrom}T00:00:00Z`;
    const res = await fetch(`${base}&status=done&done_before=${encodeURIComponent(before)}&limit=50`);
    if (!res.ok) return;
    const items: Task[] = (await res.json()).items ?? [];
    setBrandTasks((prev) => [...(prev ?? []), ...items.filter((t) => !(prev ?? []).some((p) => p.id === t.id))]);
    setBrandHasOlder(items.length === 50);
    const oldest = items.map((t) => t.completed_at as string).filter(Boolean).sort()[0];
    if (oldest) setOlderFrom((f) => (oldest.slice(0, 10) < f ? oldest.slice(0, 10) : f));
  }, [base, brandTasks, olderFrom]);
  // Prefer the user's own (live, optimistic) copy of a task when they have one.
  const projectTasks = useMemo(() => {
    const own = new Map(tasks.filter((t) => t.project_id === projectId).map((t) => [t.id, t]));
    const list = (brandTasks ?? []).map((t) => (own.has(t.id) ? { ...own.get(t.id)!, can_edit: t.can_edit } : t));
    for (const t of own.values()) if (!list.some((x) => x.id === t.id)) list.push(t);
    return list;
  }, [brandTasks, tasks, projectId]);
  const teamOptions = useMemo(() => {
    const m = new Map<string, { id: string; name: string; color: string | null }>();
    for (const t of projectTasks) if (t.team) m.set(t.team.id, t.team);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [projectTasks]);
  const visible = useMemo(() => applyTaskFilters(
    projectTasks.filter((t) => teamFilter === "all" || (teamFilter === "none" ? !t.team_id : t.team_id === teamFilter)), filters,
  ), [projectTasks, filters, teamFilter]);
  const viewOnly = () => toast.info("Only the people working on this task can change it.");

  async function api(path: string, method: string, body?: unknown) {
    const res = await fetch(`/api/tasks/projects/${projectId}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? "Failed"); return null; }
    return json;
  }
  const colRun = async (path: string, method: string, body?: unknown) => { if (await api(`/columns${path}`, method, body)) { load(); refreshTasks(); } };

  if (error) return <p className="py-16 text-center text-sm text-muted-foreground">{error}</p>;
  if (!project) return <div className="flex justify-center py-24"><FontAwesomeIcon icon={faSpinner} spin className="text-muted-foreground" /></div>;

  // "Counts as": custom columns only.
  const countsAs = (c: BoardColumn) => {
    const locked = lockedStatus(c, columns);
    const n = projectTasks.filter((t) => t.board_column_id === c.id).length;
    const set = (k: TaskStatus, ask: string) => { if (!n || window.confirm(ask)) colRun("", "PATCH", { id: c.id, status_key: k }); };
    if (locked) return (
      <DropdownMenuLabel className="flex items-center text-[11px] font-normal text-muted-foreground" title="The standard columns always keep their meaning">
        <FontAwesomeIcon icon={faLock} className="mr-2 h-3 w-3" />Counts as {STATUS_CONFIG[locked].label}
      </DropdownMenuLabel>
    );
    return (
      <>
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Counts as</DropdownMenuLabel>
        {(Object.keys(STATUS_CONFIG) as TaskStatus[]).map((k) => (
          <DropdownMenuItem key={k} onSelect={() => k !== c.status_key && set(k, `Every task in "${c.name}" will become ${STATUS_CONFIG[k].label}. Continue?`)}>
            <StatusIcon status={k} className="mr-2" />{STATUS_CONFIG[k].label}
            {c.status_key === k && <FontAwesomeIcon icon={faCheck} className="ml-auto h-3 w-3" />}
          </DropdownMenuItem>
        ))}
      </>
    );
  };

  const kanbanColumns: KanbanColumn[] = columns.map((c, i) => ({
    id: c.id, name: c.name, status_key: c.status_key,
    menu: canManage ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild><button className="rounded p-1 text-muted-foreground hover:bg-muted"><FontAwesomeIcon icon={faEllipsis} className="h-3.5 w-3.5" /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => { const n = window.prompt("Rename status", c.name); if (n?.trim()) colRun("", "PATCH", { id: c.id, name: n.trim() }); }}><FontAwesomeIcon icon={faPen} className="mr-2 h-3 w-3" />Rename</DropdownMenuItem>
          <DropdownMenuItem disabled={i === 0} onSelect={() => { const o = columns.map((x) => x.id); [o[i - 1], o[i]] = [o[i], o[i - 1]]; colRun("", "PATCH", { order: o }); }}><FontAwesomeIcon icon={faChevronLeft} className="mr-2 h-3 w-3" />Move left</DropdownMenuItem>
          <DropdownMenuItem disabled={i === columns.length - 1} onSelect={() => { const o = columns.map((x) => x.id); [o[i + 1], o[i]] = [o[i], o[i + 1]]; colRun("", "PATCH", { order: o }); }}><FontAwesomeIcon icon={faChevronRight} className="mr-2 h-3 w-3" />Move right</DropdownMenuItem>
          <DropdownMenuSeparator />
          {countsAs(c)}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-red-600 focus:text-red-600" disabled={columns.length <= 1}
            onSelect={() => window.confirm(`Delete "${c.name}"? Its tasks move to another status.`) && colRun(`?column_id=${c.id}`, "DELETE")}>
            <FontAwesomeIcon icon={faTrashCan} className="mr-2 h-3 w-3" />Delete status
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : undefined,
  }));

  const firstCol = columns[0];

  return (
    <div className="-m-3 flex h-[calc(100vh-3.5rem)] sm:-m-6">
      {/* Tools */}
      {showTools ? (
        <nav className="hidden w-[190px] shrink-0 flex-col border-r bg-muted/20 px-3 py-4 md:flex">
          <p className="mb-2 px-2 text-[13px] font-semibold">Brand</p>
          {TOOLS.map((t) => (
            <button key={t.id} onClick={() => setTool(t.id)}
              className={cn("mb-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] transition-colors", tool === t.id ? "bg-muted font-medium text-primary" : "text-foreground/85 hover:bg-muted/60")}>
              <FontAwesomeIcon icon={t.icon} className="h-4 w-4" />{t.label}
            </button>
          ))}
          <button onClick={() => setShowTools(false)} className="mt-auto flex items-center gap-2 px-3 py-2 text-[13px] text-muted-foreground hover:text-foreground">
            <FontAwesomeIcon icon={faChevronLeft} className="h-3 w-3" />Hide tools
          </button>
        </nav>
      ) : (
        <button onClick={() => setShowTools(true)} className="hidden w-8 shrink-0 items-start justify-center border-r pt-5 text-muted-foreground hover:text-foreground md:flex" title="Show tools">
          <FontAwesomeIcon icon={faChevronRight} className="h-3 w-3" />
        </button>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
          <Button className="h-9 min-h-0 gap-1.5 rounded-full px-4 text-[13px] [&_svg]:size-3.5" onClick={() => openQuickAdd({ project_id: projectId, board_column_id: firstCol?.id })}>
            <FontAwesomeIcon icon={faPlus} />New task
          </Button>
          {tool === "tasks" && (
            <div className="flex rounded-full bg-muted p-1">
              {([["table", "Table view", faTableList], ["kanban", "Kanban board", faTableColumns]] as const).map(([v, label, icon]) => (
                <button key={v} onClick={() => setView(v)} className={cn("flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium", view === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  <FontAwesomeIcon icon={icon} className="h-3.5 w-3.5" />{label}
                </button>
              ))}
            </div>
          )}
          {tool === "tasks" && (
            <Select value={teamFilter} onValueChange={setTeamFilter}>
              <SelectTrigger className="h-9 w-[170px] rounded-full text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All teams</SelectItem>
                {teamOptions.map((t) => (
                  <SelectItem key={t.id} value={t.id}><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: t.color ?? "#6366f1" }} />{t.name}</span></SelectItem>
                ))}
                <SelectItem value="none">No team</SelectItem>
              </SelectContent>
            </Select>
          )}
          {tool === "tasks" && <TaskFilters value={filters} onChange={setFilters} members={members.filter((m) => canBeAssigned(m) && (!projectMembers.length || projectMembers.some((p) => p.id === m.id)))} types={types} />}

          <div className="ml-auto flex items-center gap-3">
            <span className="hidden max-w-[220px] truncate text-sm font-semibold md:inline" title={project.name}>
              <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: project.color ?? "#6366f1" }} />{project.name}
            </span>
            <FavoriteStar id={projectId} name={project.name} className="-ml-2" />
            <button onClick={() => setTool("members")} className="flex -space-x-2" title="Members">
              {projectMembers.slice(0, 5).map((m) => (
                <span key={m.id} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-background bg-muted text-[10px] font-semibold">{initials(m.full_name)}</span>
              ))}
              {projectMembers.length > 5 && <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-background bg-muted text-[11px]">+{projectMembers.length - 5}</span>}
            </button>
            {canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><button className="flex h-9 w-9 items-center justify-center rounded-full border text-muted-foreground hover:bg-muted"><FontAwesomeIcon icon={faEllipsis} /></button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditOpen(true)}><FontAwesomeIcon icon={faPen} className="mr-2 h-3 w-3" />Edit brand</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setHistoryOpen(true)}><FontAwesomeIcon icon={faClockRotateLeft} className="mr-2 h-3 w-3" />Column history</DropdownMenuItem>
                  <DropdownMenuItem onSelect={async () => { if (await api("", "PATCH", { archived: !project.archived_at })) { load(); refreshProjects(); toast.success(project.archived_at ? "Brand restored" : "Brand archived"); } }}>
                    <FontAwesomeIcon icon={faBoxArchive} className="mr-2 h-3 w-3" />{project.archived_at ? "Restore brand" : "Archive brand"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-red-600 focus:text-red-600" onSelect={async () => {
                    if (!window.confirm(`Delete "${project.name}"? Its tasks are kept but no longer belong to a brand. Its Brand Assets (files, logo, colours) are deleted.`)) return;
                    if (await api("", "DELETE")) { await Promise.all([refreshProjects(), refreshTasks()]); router.push("/dashboard/actions/brands"); }
                  }}><FontAwesomeIcon icon={faTrashCan} className="mr-2 h-3 w-3" />Delete brand</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Mobile tool switcher */}
        <div className="flex gap-1 overflow-x-auto border-b px-3 py-2 md:hidden">
          {TOOLS.map((t) => <button key={t.id} onClick={() => setTool(t.id)} className={cn("shrink-0 rounded-full px-3 py-1 text-xs", tool === t.id ? "bg-muted font-medium" : "text-muted-foreground")}>{t.label}</button>)}
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          {tool === "tasks" && view === "kanban" && (
            <BordioKanban olderClosed={{ has: brandHasOlder, load: loadOlderBrandClosed }}
              columns={kanbanColumns}
              columnOf={(t) => (columns.some((c) => c.id === t.board_column_id) ? t.board_column_id! : columns.find((c) => c.status_key === t.status)?.id ?? firstCol?.id ?? "")}
              tasks={visible}
              onMove={(t, col) => (t.can_edit === false ? viewOnly() : updateTask(t.id, { board_column_id: col.id }))}
              onOpen={openTask}
              onDone={(t) => (t.can_edit === false ? viewOnly() : updateTask(t.id, { status: "done" }))}
              onAdd={(col) => openQuickAdd({ project_id: projectId, board_column_id: col.id })}
            />
          )}
          {tool === "tasks" && view === "table" && (
            <BordioTable tasks={visible} columns={columns} olderClosed={{ has: brandHasOlder, load: loadOlderBrandClosed }} onOpen={openTask} onCreate={() => openQuickAdd({ project_id: projectId, board_column_id: firstCol?.id })} />
          )}
          {tool === "files" && <BrandFiles projectId={projectId} onOpenTask={openTaskById} />}
          {tool === "assets" && <BrandAssets projectId={projectId} brandName={project.name} />}
          {tool === "calendar" && <WeeklyPlanner projectId={projectId} title={project.name} tasks={projectTasks} onWeek={showFrom} />}
          {tool === "notes" && <ProjectNotes projectId={projectId} />}
          {tool === "members" && (
            <MembersTool
              members={projectMembers} canManage={canManage} workspaceMembers={members} teams={teams}
              onAdd={async (ids) => { if (await api("/members", "POST", { user_ids: ids })) load(); }}
              onRemove={async (id) => { if (await api(`/members?user_id=${id}`, "DELETE")) load(); }}
              onRole={async (id, role) => { if (await api("/members", "PATCH", { user_id: id, role })) load(); }}
            />
          )}
        </div>
      </div>

      <ColumnHistory open={historyOpen} onOpenChange={setHistoryOpen} projectId={projectId} />
      <EditProjectDialog open={editOpen} onOpenChange={setEditOpen} project={project}
        onSave={async (b) => { if (await api("", "PATCH", b)) { setEditOpen(false); load(); refreshProjects(); refreshTasks(); toast.success("Brand updated"); } }} />
    </div>
  );
}

const ROLE_ORDER = ["owner", "admin", "member", "assigned"];

function MembersTool({ members, canManage, workspaceMembers, teams, onAdd, onRemove, onRole }: {
  members: ProjectMember[]; canManage: boolean; workspaceMembers: TaskMember[]; teams: { id: string; name: string; member_ids: string[] }[];
  onAdd: (ids: string[]) => void; onRemove: (id: string) => void; onRole: (id: string, role: "admin" | "member") => void;
}) {
  const sorted = [...members].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.full_name.localeCompare(b.full_name));
  return (
    <div className="max-w-5xl">
      {canManage && (
        <div className="mb-4 flex items-center gap-3">
          <span className="text-[13px] text-muted-foreground">Add to brand</span>
          <AssigneePicker value={[]} members={workspaceMembers.filter((m) => !members.some((p) => p.id === m.id && p.role !== "assigned"))} teams={teams}
            onAddUsers={onAdd} onAddTeam={(tid) => onAdd(teams.find((t) => t.id === tid)?.member_ids ?? [])} onRemove={() => {}} />
        </div>
      )}
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-2.5 font-semibold text-foreground">People <span className="ml-1 rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">{members.length}</span></th>
            <th className="py-2.5 font-normal">Email</th>
            <th className="py-2.5 font-normal">Role</th>
            <th className="py-2.5 font-normal">Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sorted.map((m) => (
            <tr key={m.id} className="group border-b border-border/60">
              <td className="py-2.5">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">{initials(m.full_name)}</span>{m.full_name}
                </span>
              </td>
              <td className="py-2.5 text-muted-foreground">{m.email ?? "—"}</td>
              <td className="py-2.5">
                {canManage && m.role !== "owner" && m.role !== "assigned" ? (
                  <select value={m.role} onChange={(e) => onRole(m.id, e.target.value as "admin" | "member")} className="rounded bg-transparent py-1 hover:bg-muted focus:outline-none">
                    <option value="member">Member</option>
                    <option value="admin">Brand admin</option>
                  </select>
                ) : ROLE_LABEL[m.role]}
              </td>
              <td className="py-2.5"><span className="inline-flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", m.disabled ? "bg-muted-foreground/50" : "bg-emerald-500")} />{m.disabled ? "Inactive" : "Active"}</span></td>
              <td className="py-2.5 text-right">
                {canManage && m.role !== "owner" && m.role !== "assigned" && (
                  <button className="opacity-0 group-hover:opacity-70" onClick={() => window.confirm(`Remove ${m.full_name} from this brand?`) && onRemove(m.id)} aria-label="Remove">
                    <FontAwesomeIcon icon={faXmark} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Who changed the brand's columns, newest first. */
function ColumnHistory({ open, onOpenChange, projectId }: { open: boolean; onOpenChange: (o: boolean) => void; projectId: string }) {
  const [rows, setRows] = useState<{ id: string; who: string; text: string; at: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setRows(null); setError(null);
    fetch(`/api/tasks/projects/${projectId}/columns`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); if (live) setRows(j.history); })
      .catch((e) => live && setError(e.message || "Could not load the history"));
    return () => { live = false; };
  }, [open, projectId]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Column history</DialogTitle></DialogHeader>
        {error ? <p className="py-6 text-center text-sm text-muted-foreground">{error}</p>
          : !rows ? <p className="py-6 text-center text-muted-foreground"><FontAwesomeIcon icon={faSpinner} spin /></p>
          : rows.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No column changes recorded yet.</p>
          : <ul className="max-h-80 divide-y overflow-y-auto text-[13px]">
            {rows.map((r) => (
              <li key={r.id} className="py-2.5">
                <p><span className="font-medium">{r.who}</span> {r.text}</p>
                <p className="text-xs text-muted-foreground">{new Date(r.at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</p>
              </li>
            ))}
          </ul>}
      </DialogContent>
    </Dialog>
  );
}

function EditProjectDialog({ open, onOpenChange, project, onSave }: {
  open: boolean; onOpenChange: (o: boolean) => void; project: ProjectInfo; onSave: (b: Record<string, unknown>) => void;
}) {
  const [name, setName] = useState(project.name);
  const [key, setKey] = useState(project.key ?? "");
  const [description, setDescription] = useState(project.description ?? "");
  const [color, setColor] = useState(project.color ?? "#6366f1");
  useEffect(() => { if (open) { setName(project.name); setKey(project.key ?? ""); setDescription(project.description ?? ""); setColor(project.color ?? "#6366f1"); } }, [open, project]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Edit brand</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Brand name" />
            <Input value={key} onChange={(e) => setKey(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6))} placeholder="KEY" className="w-24 font-mono" title="Task key prefix, e.g. DES" />
          </div>
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" />
          <div className="flex gap-1.5">
            {TASK_COLORS.map((c) => (
              <button key={c} onClick={() => setColor(c)} className={cn("h-6 w-6 rounded-full border-2", color === c ? "border-foreground" : "border-transparent")} style={{ backgroundColor: c }} aria-label={c} />
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!name.trim() || key.length < 2} onClick={() => onSave({ name: name.trim(), key, description: description.trim(), color })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
