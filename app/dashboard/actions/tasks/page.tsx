"use client";

import { useMemo, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPlus, faTableList, faTableColumns, faCircleInfo } from "@fortawesome/free-solid-svg-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useTasksContext } from "@/modules/tasks/context/tasks-context";
import { BordioKanban, type KanbanColumn } from "@/modules/tasks/components/bordio-kanban";
import { BordioTable } from "@/modules/tasks/components/bordio-table";
import { TaskFilters, applyTaskFilters, EMPTY_FILTERS, type TaskFilterState } from "@/modules/tasks/components/task-filters";
import { STATUS_CONFIG, canBeAssigned, type TaskStatus } from "@/modules/tasks/types";
import { cn } from "@/lib/utils";
import { MentionsInbox } from "@/modules/tasks/components/mentions-inbox";
import { useShellProfile } from "@/lib/supabase/profile-context";

const COLUMNS: KanbanColumn[] = (Object.keys(STATUS_CONFIG) as TaskStatus[]).map((s) => ({ id: s, name: STATUS_CONFIG[s].label, status_key: s }));

/** My work across all brands — table / kanban with filters. */
export default function AllTasksPage() {
  const { tasks, members, types, projects, teams, taskTeams, isLead, currentUserId, openQuickAdd, openTask, openTaskById, updateTask } = useTasksContext();
  // People outside every team only see tasks without a team and their own: say so, instead of an unexplained empty list.
  const inNoTeam = !isLead && !!currentUserId && members.length > 0 && !teams.some((t) => t.member_ids.includes(currentUserId));
  // People in just one team see that team's fields here too; otherwise the common columns.
  const onlyTeam = !isLead && teams.length === 1 ? teams[0].id : undefined;
  // Remembers Table or Kanban on this browser.
  const [view, setViewState] = useState<"table" | "kanban">("kanban");
  useEffect(() => { try { if (localStorage.getItem("vividview-tasks-view") === "table") setViewState("table"); } catch {} }, []);
  const setView = (v: "table" | "kanban") => { setViewState(v); try { localStorage.setItem("vividview-tasks-view", v); } catch {} };
  // The CEO doesn't do tasks: Everyone, plus a Mentions inbox, instead of "My work".
  const isCeo = useShellProfile()?.role === "super_admin";
  const [mineOnly, setMineOnly] = useState(!isCeo);
  const [mentions, setMentions] = useState(false);
  const [team, setTeam] = useState("all");
  const [filters, setFilters] = useState<TaskFilterState>(EMPTY_FILTERS);

  // Leads filter by anyone; others by their teammates and the people on tasks they can see.
  const people = useMemo(() => {
    const near = new Set([...teams.flatMap((t) => t.member_ids), ...tasks.flatMap((t) => t.assignees.map((a) => a.id))]);
    return members.filter((m) => canBeAssigned(m) && (isLead || m.id === currentUserId || near.has(m.id)));
  }, [members, teams, tasks, isLead, currentUserId]);

  // Team filter: the person's teams, plus any other team whose tasks they can see.
  const teamOptions = useMemo(() => {
    const m = new Map<string, { id: string; name: string; color: string | null }>();
    for (const t of teams) m.set(t.id, { id: t.id, name: t.name, color: t.color ?? null });
    for (const t of tasks) if (t.team && !m.has(t.team.id)) m.set(t.team.id, t.team);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [teams, tasks]);
  const pickedTeam = team === "all" || team === "none" ? undefined : team;
  // New tasks go to the chosen team when the person may use it.
  const newIn = taskTeams.some((t) => t.id === pickedTeam) ? { team_id: pickedTeam } : {};

  const visible = useMemo(() => {
    const scoped = mineOnly ? tasks.filter((t) => t.assignees.some((a) => a.id === currentUserId) || (!t.assignees.length && t.created_by === currentUserId)) : tasks;
    return applyTaskFilters(scoped.filter((t) => team === "all" || (team === "none" ? !t.team_id : t.team_id === team)), filters);
  }, [tasks, mineOnly, currentUserId, filters, team]);

  return (
    <div className="-m-3 flex h-[calc(100vh-3.5rem)] flex-col sm:-m-6">
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
        <Button className="h-9 rounded-full px-4" onClick={() => openQuickAdd(newIn)}>
          <FontAwesomeIcon icon={faPlus} className="mr-1.5 h-3.5 w-3.5" />New task
        </Button>
        <div className={cn("flex rounded-full bg-muted p-1", mentions && "pointer-events-none opacity-40")}>
          {([["table", "Table view", faTableList], ["kanban", "Kanban board", faTableColumns]] as const).map(([v, label, icon]) => (
            <button key={v} onClick={() => setView(v)} className={cn("flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium", view === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              <FontAwesomeIcon icon={icon} className="h-3.5 w-3.5" />{label}
            </button>
          ))}
        </div>
        {isCeo ? (
          <div className="flex rounded-full bg-muted p-1">
            {([[false, "Everyone"], [true, "Mentions"]] as const).map(([v, label]) => (
              <button key={label} onClick={() => { setMentions(v); setMineOnly(false); }} className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium", mentions === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>{label}</button>
            ))}
          </div>
        ) : (
          <div className="flex rounded-full bg-muted p-1">
            {([[true, "My work"], [false, isLead || inNoTeam || !teams.length ? "Everyone" : "My team"]] as const).map(([v, label]) => (
              <button key={label} onClick={() => setMineOnly(v)} className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium", mineOnly === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>{label}</button>
            ))}
          </div>
        )}
        {teamOptions.length > 0 && (
          <Select value={team} onValueChange={(v) => { setTeam(v); if (v !== "all") setMineOnly(false); }} disabled={mentions}>
            <SelectTrigger aria-label="Team" className="h-9 w-[170px] rounded-full text-[13px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams</SelectItem>
              {teamOptions.map((t) => (
                <SelectItem key={t.id} value={t.id}><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: t.color ?? "#6366f1" }} />{t.name}</span></SelectItem>
              ))}
              <SelectItem value="none">No team</SelectItem>
            </SelectContent>
          </Select>
        )}
        <div className={cn("ml-auto", mentions && "pointer-events-none opacity-40")}><TaskFilters value={filters} onChange={setFilters} members={people} types={types} brands={projects} /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {inNoTeam && (
          <p role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[13px] text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
            <FontAwesomeIcon icon={faCircleInfo} className="h-3.5 w-3.5 shrink-0" />
            You’re not in a team yet. Team tasks appear here once you’re added to a team.
          </p>
        )}
        {mentions ? (
          <MentionsInbox onOpen={openTaskById} />
        ) : view === "kanban" ? (
          <BordioKanban
            columns={COLUMNS}
            columnOf={(t) => t.status}
            tasks={visible}
            onMove={(t, col) => updateTask(t.id, { status: col.status_key })}
            onOpen={openTask}
            onToggleDone={(t) => updateTask(t.id, { status: t.status === "done" ? "todo" : "done" })}
            onAdd={(col) => openQuickAdd({ status: col.status_key, ...newIn })}
          />
        ) : (
          <BordioTable key={pickedTeam ?? onlyTeam ?? "all"} teamId={pickedTeam ?? onlyTeam} tasks={visible} onOpen={openTask} onCreate={() => openQuickAdd(newIn)} />
        )}
      </div>
    </div>
  );
}
