"use client";

import { dateLocale } from "@/lib/user-prefs";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Inbox, PanelRightClose, PanelRightOpen, AlertCircle, X } from "@/components/shared/fa-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCalendar, faTableColumns, faTableList } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTasksContext } from "../context/tasks-context";
import { TaskCard, TASK_DRAG_TYPE } from "./task-card";
import { BordioKanban, type KanbanColumn } from "./bordio-kanban";
import { BordioTable } from "./bordio-table";
import { STATUS_CONFIG, canBeAssigned, isMine, type Task, type TaskStatus } from "../types";
import { BrandPicker } from "./brand-picker";
import { useWeek } from "../hooks/use-today";
import { toast } from "sonner";
import { addDays, formatWeekRange, thisWeek, toISODate, weekDays } from "../dates";
import { cn } from "@/lib/utils";
import { useShellProfile } from "@/lib/supabase/profile-context";

type Scope = "me" | "all" | string; // string = a member's user id

/** Opens Create task with this day, person, brand and team already filled in. */
function AddHere({ onClick, label = "Add task" }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground">
      <Plus className="h-3.5 w-3.5" />{label}
    </button>
  );
}

type Mode = "kanban" | "table" | "planner";
const MODES = [["kanban", "Kanban board", faTableColumns], ["table", "Table view", faTableList], ["planner", "Planner", faCalendar]] as const;
const MODE_KEY = "vividview-mywork-view";
const COLUMNS: KanbanColumn[] = (Object.keys(STATUS_CONFIG) as TaskStatus[]).map((s) => ({ id: s, name: STATUS_CONFIG[s].label, status_key: s }));

/** Weekly planner: 7 day columns, drag & drop, inline add and a waiting list. */
export function WeeklyPlanner({ projectId, teamId, title = "Planner", tasks: given, onWeek, modes }: {
  projectId?: string; teamId?: string; title?: string;
  /** Tasks to show instead of the person's own list (a brand shows every team's tasks). */
  tasks?: Task[];
  /** Told the first day shown, to load older completed tasks for `tasks`. */
  onWeek?: (from: string) => void;
  /** My work page: switch between Kanban, Table and the week. */
  modes?: boolean;
} = {}) {
  const { tasks: own, loading, members, teams, isLead, projects, currentUserId, taskTeams, updateTask, openTask, openQuickAdd, reminders, ensureClosedFrom } = useTasksContext();
  const tasks = given ?? own;
  const [hideReminders, setHideReminders] = useState(false);
  const [brand, setBrand] = useState<string>("all");
  const { today, weekStart, setWeekStart } = useWeek();
  const isCeo = useShellProfile()?.role === "super_admin";
  // My work opens on Kanban (the CEO's Planner on the week); the last choice is remembered on this browser.
  const [mode, setModeState] = useState<Mode>(modes && !isCeo ? "kanban" : "planner");
  useEffect(() => {
    if (!modes) return;
    try { const m = MODES.find(([v]) => v === localStorage.getItem(MODE_KEY)); if (m) setModeState(m[0]); } catch {}
  }, [modes]);
  const setMode = (m: Mode) => { setModeState(m); try { localStorage.setItem(MODE_KEY, m); } catch {} };
  const week = mode === "planner";
  // The CEO doesn't do tasks: the planner opens on everyone.
  const [scope, setScope] = useState<Scope>(projectId || teamId || isCeo ? "all" : "me");
  // Leads can look at anyone; others at the people in their own teams (they don't receive other teams' tasks).
  const myTeams = teams.filter((t) => !!currentUserId && t.member_ids.includes(currentUserId));
  const people = members.filter((m) => m.id !== currentUserId && canBeAssigned(m) && (teamId
    ? teams.some((t) => t.id === teamId && t.member_ids.includes(m.id))
    : isLead || myTeams.some((t) => t.member_ids.includes(m.id))));
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [showWaiting, setShowWaiting] = useState(false);
  const [colWidth, setColWidth] = useState(240);
  const [showDone, setShowDone] = useState(true);

  useEffect(() => {
    try { const w = Number(localStorage.getItem("planner:colWidth")); if (w >= 160 && w <= 480) setColWidth(w); } catch {}
  }, []);

  /** Drag a column's right edge to resize every day column (remembered per browser). */
  function startResize(e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX, startW = colWidth;
    let w = startW;
    const move = (ev: MouseEvent) => { w = Math.min(480, Math.max(160, startW + ev.clientX - startX)); setColWidth(w); };
    const up = () => {
      window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
      document.body.style.cursor = ""; document.body.style.userSelect = "";
      try { localStorage.setItem("planner:colWidth", String(w)); } catch {}
    };
    document.body.style.cursor = "col-resize"; document.body.style.userSelect = "none";
    window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
  }

  const days = useMemo(() => weekDays(weekStart), [weekStart]);
  // An older week shows its completed tasks too (they load on demand).
  useEffect(() => { ensureClosedFrom(toISODate(weekStart)); onWeek?.(toISODate(weekStart)); }, [weekStart, ensureClosedFrom, onWeek]);
  const scopeUser = scope === "me" ? currentUserId : scope === "all" ? null : scope;

  const visible = useMemo(
    () => tasks.filter((t) =>
      (!projectId || t.project_id === projectId) &&
      (!teamId || t.team_id === teamId) &&
      (brand === "all" || (brand === "none" ? !t.project_id : t.project_id === brand)) &&
      (!scopeUser || isMine(t, scopeUser))),
    [tasks, scopeUser, projectId, teamId, brand],
  );

  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of visible) {
      if (!t.planned_date) continue;
      if (!showDone && t.status === "done") continue;
      const list = map.get(t.planned_date) ?? [];
      list.push(t);
      map.set(t.planned_date, list);
    }
    for (const list of map.values()) list.sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.position - b.position);
    return map;
  }, [visible, showDone]);

  const listed = useMemo(() => (showDone ? visible : visible.filter((t) => t.status !== "done")), [visible, showDone]);
  const waiting = useMemo(() => visible.filter((t) => !t.planned_date && t.status !== "done"), [visible]);
  const overdue = useMemo(() => visible.filter((t) => t.planned_date && t.planned_date < today && t.status !== "done"), [visible, today]);

  /** Another team's task can only be looked at. */
  function locked(t: Task) {
    if (t.can_edit !== false) return false;
    toast.info("Only the people working on this task can change it.");
    return true;
  }

  function toggleDone(t: Task) {
    if (locked(t)) return;
    updateTask(t.id, { status: t.status === "done" ? "todo" : "done" });
  }

  function handleDrop(e: React.DragEvent, plannedDate: string | null) {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData(TASK_DRAG_TYPE) || e.dataTransfer.getData("text/plain");
    const task = tasks.find((t) => t.id === id);
    if (task && task.planned_date !== plannedDate && !locked(task)) updateTask(id, { planned_date: plannedDate });
  }

  const dropProps = (key: string, plannedDate: string | null) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (dragOver !== key) setDragOver(key); },
    onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDragOver(null); },
    onDrop: (e: React.DragEvent) => handleDrop(e, plannedDate),
  });

  // As on the Tasks page: people in one team see that team's fields in the table.
  const tableTeam = !isLead && teams.length === 1 ? teams[0].id : undefined;
  // Someone who can only use one team gets it filled in, so the task stays within that team.
  const onlyTeam = taskTeams.length === 1 && (!scopeUser || taskTeams[0].member_ids.includes(scopeUser)) ? taskTeams[0].id : undefined;
  const createFor = (plannedDate?: string | null, status?: TaskStatus) => () => openQuickAdd({
    planned_date: plannedDate,
    ...(status ? { status } : {}),
    project_id: projectId ?? (brand === "all" || brand === "none" ? undefined : brand),
    team_id: teamId ?? onlyTeam,
    assignee_ids: scopeUser ? [scopeUser] : undefined,
  });

  return (
    <div className="flex flex-col h-[calc(100vh-7.5rem)] min-h-[520px]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 pb-3">
        <h1 className="text-lg font-semibold mr-2">{modes && !isCeo ? "My work" : title}</h1>
        {modes && (
          <div className="flex rounded-full bg-muted p-1">
            {MODES.map(([v, label, icon]) => (
              <button key={v} aria-pressed={mode === v} onClick={() => setMode(v)} className={cn("flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-medium", mode === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                <FontAwesomeIcon icon={icon} className="h-3.5 w-3.5" />{label}
              </button>
            ))}
          </div>
        )}
        {week && <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" className="h-8" onClick={() => setWeekStart(thisWeek())}>Today</Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setWeekStart((w) => addDays(w, -7))}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setWeekStart((w) => addDays(w, 7))}><ChevronRight className="h-4 w-4" /></Button>
        </div>}
        {week && <span className="text-sm font-medium">{formatWeekRange(weekStart)}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!projectId && <BrandPicker filter brands={projects} value={brand} onChange={setBrand} className="h-8 w-[160px] text-xs" />}
          {!projectId && <Select value={scope} onValueChange={setScope}>
            <SelectTrigger className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {!isCeo && <SelectItem value="me">My tasks</SelectItem>}
              {(isLead || teamId || myTeams.length > 0) && <SelectItem value="all">{isLead ? "Everyone" : "My team"}</SelectItem>}
              {people.map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
            </SelectContent>
          </Select>}
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />Show done
          </label>
          <Button size="sm" className="h-8" onClick={createFor(week ? today : undefined)}><Plus className="h-4 w-4 mr-1.5" />Task</Button>
          {week && <Button variant="ghost" size="icon" className="hidden h-8 w-8 md:inline-flex" title={showWaiting ? "Hide waiting list" : "Show waiting list"} onClick={() => setShowWaiting((v) => !v)}>
            {showWaiting ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </Button>}
        </div>
      </div>

      {!projectId && !hideReminders && reminders.length > 0 && (() => {
        const overdueCount = reminders.filter((r) => r.days < 0).length;
        const todayCount = reminders.filter((r) => r.days === 0).length;
        const tomorrowCount = reminders.filter((r) => r.days === 1).length;
        const behind = overdueCount > 0;
        return (
          <div className={cn("mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-2.5 text-[13px]", behind ? "border-red-500/30 bg-red-500/[0.06]" : "border-amber-500/30 bg-amber-500/[0.06]")}>
            <AlertCircle className={cn("h-4 w-4", behind ? "text-red-500" : "text-amber-500")} />
            <span className="font-medium">
              {behind ? "You are behind: " : "Deadlines coming up: "}
              {[overdueCount && `${overdueCount} overdue`, todayCount && `${todayCount} due today`, tomorrowCount && `${tomorrowCount} due tomorrow`].filter(Boolean).join(" · ")}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {reminders.slice(0, 4).map((r) => (
                <button key={r.id} onClick={() => { const t = tasks.find((x) => x.id === r.id); if (t) openTask(t); }}
                  className="max-w-[220px] truncate rounded-full border bg-background px-2.5 py-0.5 text-xs hover:border-foreground/30">{r.title}</button>
              ))}
              {reminders.length > 4 && <span className="self-center text-xs text-muted-foreground">+{reminders.length - 4} more</span>}
            </span>
            <button onClick={() => setHideReminders(true)} aria-label="Dismiss" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
          </div>
        );
      })()}

      {mode === "kanban" && (
        <div className="min-h-0 flex-1 overflow-auto">
          <BordioKanban columns={COLUMNS} columnOf={(t) => t.status} tasks={listed} onMove={(t, col) => updateTask(t.id, { status: col.status_key })}
            onOpen={openTask} onToggleDone={toggleDone} onAdd={(col) => createFor(undefined, col.status_key)()} />
        </div>
      )}
      {mode === "table" && (
        <div className="min-h-0 flex-1 overflow-auto">
          <BordioTable key={tableTeam ?? "all"} teamId={tableTeam} tasks={listed} onOpen={openTask} onCreate={createFor()} />
        </div>
      )}

      {week && <div className="flex flex-1 min-h-0 gap-3">
        {/* Week */}
        <div className="flex-1 min-w-0 overflow-x-auto">
          <div className="grid h-full gap-3" style={{ gridTemplateColumns: `repeat(7, minmax(${colWidth}px, 1fr))` }}>
            {days.map((d) => {
              const iso = toISODate(d);
              const list = byDay.get(iso) ?? [];
              const openCount = list.filter((t) => t.status !== "done").length;
              const isToday = iso === today;
              const isPast = iso < today;
              return (
                <section
                  key={iso}
                  {...dropProps(iso, iso)}
                  className={cn(
                    "group/day relative flex flex-col min-h-0 rounded-xl border bg-muted/30 transition-colors",
                    isToday && "border-primary/40 bg-primary/[0.03]",
                    dragOver === iso && "ring-2 ring-primary/40 bg-primary/5",
                  )}
                >
                  <div onMouseDown={startResize} onDoubleClick={() => { setColWidth(240); try { localStorage.removeItem("planner:colWidth"); } catch {} }}
                    title="Drag to resize columns, double-click to reset"
                    className="absolute -right-2 top-0 z-10 h-full w-2.5 cursor-col-resize rounded transition-colors hover:bg-primary/30" />
                  <header className="flex items-center justify-between px-3 pt-2.5 pb-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className={cn("text-xs font-medium uppercase", isPast ? "text-muted-foreground/60" : "text-muted-foreground")}>
                        {d.toLocaleDateString(dateLocale(), { weekday: "short" })}
                      </span>
                      <span className={cn(
                        "text-sm font-semibold",
                        isToday && "flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-primary-foreground",
                        isPast && !isToday && "text-muted-foreground/70",
                      )}>
                        {d.getDate()}
                      </span>
                    </div>
                    {openCount > 0 && <span className="rounded-full bg-muted px-1.5 text-[10px] font-medium text-muted-foreground">{openCount}</span>}
                  </header>

                  <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 space-y-1.5">
                    {loading && list.length === 0 && [0, 1].map((i) => <div key={i} className="h-14 rounded-lg bg-muted/60 animate-pulse" />)}
                    {list.map((t) => <TaskCard key={t.id} task={t} onOpen={openTask} onToggleDone={toggleDone} />)}
                    <AddHere onClick={createFor(iso)} />
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* Waiting list */}
        {showWaiting && (
          <aside
            {...dropProps("waiting", null)}
            className={cn("hidden md:flex w-72 shrink-0 flex-col min-h-0 rounded-xl border bg-card transition-colors", dragOver === "waiting" && "ring-2 ring-primary/40 bg-primary/5")}
          >
            <header className="flex items-center justify-between px-3 pt-2.5 pb-2 border-b">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Inbox className="h-4 w-4 text-muted-foreground" />Waiting list</h2>
              <span className="text-xs text-muted-foreground">{waiting.length}</span>
            </header>
            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
              {overdue.length > 0 && (
                <div className="mb-2">
                  <p className="flex items-center gap-1 px-1 pb-1 text-[11px] font-medium text-red-600"><AlertCircle className="h-3 w-3" />Overdue ({overdue.length}) — drag to a day</p>
                  <div className="space-y-1.5">{overdue.map((t) => <TaskCard key={t.id} task={t} onOpen={openTask} onToggleDone={toggleDone} />)}</div>
                </div>
              )}
              <AddHere onClick={createFor(null)} label="Add to waiting list" />
              {waiting.map((t) => <TaskCard key={t.id} task={t} onOpen={openTask} onToggleDone={toggleDone} />)}
              {waiting.length === 0 && overdue.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">Unscheduled tasks land here. Drag one onto a day to plan it.</p>
              )}
            </div>
          </aside>
        )}
      </div>}

    </div>
  );
}
