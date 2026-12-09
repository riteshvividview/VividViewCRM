"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPlus } from "@fortawesome/free-solid-svg-icons";
import { TaskCard, TASK_DRAG_TYPE } from "./task-card";
import type { Task, TaskStatus } from "../types";
import { StatusIcon } from "./task-icons";
import { cn } from "@/lib/utils";
import { useTasksContext } from "../context/tasks-context";
import { LoadOnScroll, useShown } from "./load-on-scroll";

const STEP = 20;
/** Completed tasks older than those downloaded: fetched when the Done column is scrolled to its end. */
export interface OlderClosed { has: boolean; load: () => Promise<void> }

export interface KanbanColumn {
  id: string;
  name: string;
  status_key: TaskStatus;
  /** Optional header menu (rename, recolour…), rendered next to the count. */
  menu?: React.ReactNode;
}

interface Props {
  columns: KanbanColumn[];
  /** Which column a task belongs to. */
  columnOf: (task: Task) => string;
  tasks: Task[];
  onMove: (task: Task, column: KanbanColumn) => void;
  onOpen: (task: Task) => void;
  onDone: (task: Task) => void;
  onAdd: (column: KanbanColumn) => void;
  /** Brand pages load their own completed tasks; elsewhere the app's list is used. */
  olderClosed?: OlderClosed;
}

/** Bordio kanban: centered headers with status icon + count, type-coloured cards, drag between columns. */
export function BordioKanban({ columns, columnOf, tasks, onMove, onOpen, onDone, onAdd, olderClosed }: Props) {
  const [over, setOver] = useState<string | null>(null);
  const ctx = useTasksContext();
  const older = olderClosed ?? { has: ctx.hasOlderClosed, load: ctx.loadOlderClosed };

  return (
    <div className="flex h-full min-h-[60vh] gap-0 overflow-x-auto pb-2">
      {columns.map((col) => {
        const list = tasks
          .filter((t) => columnOf(t) === col.id)
          .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.position - b.position);
        return (
          <section
            key={col.id}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== col.id) setOver(col.id); }}
            onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const t = tasks.find((x) => x.id === e.dataTransfer.getData(TASK_DRAG_TYPE));
              if (t && columnOf(t) !== col.id) onMove(t, col);
            }}
            className={cn("group/col flex min-w-[188px] max-w-[300px] flex-1 flex-col border-r border-border/60 px-2.5 transition-colors last:border-r-0", over === col.id && "bg-primary/5")}
          >
            <header className="relative flex h-12 items-center justify-center gap-2 border-b border-border/60 text-[13px] font-semibold">
              <StatusIcon status={col.status_key} />
              <span className="truncate">{col.name}</span>
              <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">{list.length > 999 ? "999+" : list.length}</span>
              {col.menu && <span className="absolute right-0 opacity-0 transition-opacity group-hover/col:opacity-100">{col.menu}</span>}
            </header>
            <div className="flex-1 space-y-2 overflow-y-auto py-2.5">
              <Cards list={list} onOpen={onOpen} onDone={onDone} older={col.status_key === "done" ? older : null} />
              {/* New tasks can't start with client changes. */}
              {col.status_key !== "client_changes" && <button
                onClick={() => onAdd(col)}
                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/col:opacity-100"
              >
                <FontAwesomeIcon icon={faPlus} className="h-3 w-3" />Add task
              </button>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** A column's cards, 20 at a time as it is scrolled; the Done column then fetches older completed tasks. */
function Cards({ list, onOpen, onDone, older }: { list: Task[]; onOpen: (t: Task) => void; onDone: (t: Task) => void; older: OlderClosed | null }) {
  const [n, more] = useShown(STEP);
  return (
    <>
      {list.slice(0, n).map((t) => <TaskCard key={t.id} task={t} onOpen={onOpen} onDone={onDone} showFields />)}
      <LoadOnScroll more={n < list.length || !!older?.has} onMore={n < list.length ? more : () => older!.load().then(more)} />
    </>
  );
}
