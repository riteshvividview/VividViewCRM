"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faComment } from "@fortawesome/free-regular-svg-icons";
import { faPaperclip, faRepeat, faCheck, faCircleCheck, faPenToSquare } from "@fortawesome/free-solid-svg-icons";
import type { Task } from "../types";
import { cn } from "@/lib/utils";
import { cardColor, dueLabel, initials } from "../lib/bordio";
import { dateLocale } from "@/lib/user-prefs";
import { useTasksContext } from "../context/tasks-context";
import { customValueText } from "../lib/team-fields";
import { PriorityChip } from "./task-icons";

export const TASK_DRAG_TYPE = "application/x-vivid-task";

interface TaskCardProps {
  task: Task;
  onOpen: (task: Task) => void;
  /** Completes an open task. */
  onDone?: (task: Task) => void;
  /** Kept for API compatibility; Bordio cards never show the project. */
  hideProject?: boolean;
  /** Smaller card (team grid). */
  compact?: boolean;
  draggable?: boolean;
  /** Also list the team's own fields that are filled in (boards). */
  showFields?: boolean;
}

/**
 * Bordio card: solid type-coloured card (red when overdue, grey when done) with
 * an assignee initials badge, bold title, priority chip, due text and
 * comment / attachment counters.
 */
export function TaskCard({ task, onOpen, onDone, compact, draggable = true, showFields }: TaskCardProps) {
  const done = task.status === "done";
  const bg = cardColor(task);
  const due = dueLabel(task);
  const assignee = task.assignees[0];
  const { fieldsOf } = useTasksContext();
  const own = showFields
    ? fieldsOf(task.team_id).custom.map((f) => ({ id: f.id, label: f.label, text: customValueText(f, task.custom_fields?.[f.id], dateLocale()) })).filter((f) => f.text)
    : [];
  const changes = task.changes_count ?? 0;

  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData(TASK_DRAG_TYPE, task.id);
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => onOpen(task)}
      className={cn(
        "group relative cursor-pointer select-none rounded-[10px] text-white shadow-sm transition-[transform,box-shadow,filter]",
        "hover:shadow-md hover:brightness-110 active:scale-[0.99]",
        compact ? "px-2.5 py-2" : "px-3 py-2.5",
        done && "text-white/70",
      )}
      style={{ backgroundColor: bg }}
    >
      <div className="flex items-start gap-2">
        <span
          title={assignee?.full_name ?? "Unassigned"}
          className={cn(
            "mt-px flex shrink-0 items-center justify-center rounded-full bg-black/25 font-semibold tracking-wide text-white/90",
            compact ? "h-5 w-5 text-[9px]" : "h-6 w-6 text-[10px]",
          )}
        >
          {initials(assignee?.full_name)}
        </span>
        <p className={cn("flex-1 break-words font-semibold leading-snug", compact ? "text-[12px]" : "text-[13px]", done && "font-medium")}>
          {task.hold_at && <span className="mr-1 inline-flex items-center rounded bg-black/30 px-1 py-px align-middle text-[9px] font-bold uppercase tracking-wide text-amber-200" title={task.hold_reason ?? "On hold"}>On hold</span>}
          {task.title}
        </p>
        {/* Open tasks only: an empty circle on hover, with a tick when pointed at. Done tasks are reopened from the task or by dragging. */}
        {onDone && !done && (
          <button
            type="button" aria-label="Mark as done" title="Mark as done"
            onClick={(e) => { e.stopPropagation(); onDone(task); }}
            className="group/done mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-white/70 opacity-0 transition-opacity hover:bg-white/20 focus-visible:opacity-100 group-hover:opacity-100"
          >
            <FontAwesomeIcon icon={faCheck} className="h-2.5 w-2.5 opacity-0 group-hover/done:opacity-100 group-focus-visible/done:opacity-100" />
          </button>
        )}
      </div>

      {!compact && !done && task.priority !== "none" && <PriorityChip priority={task.priority} className="mr-1.5 mt-2" />}

      {!compact && changes > 0 && (
        <span className="mt-2 inline-flex items-center gap-1 rounded bg-white/20 px-1.5 py-[1px] text-[11px] font-medium" title="Times the client asked for changes">
          <FontAwesomeIcon icon={faPenToSquare} className="h-2.5 w-2.5" />{changes} change{changes === 1 ? "" : "s"}
        </span>
      )}
      {own.length > 0 && (
        <div className="mt-2 space-y-0.5 text-[11.5px] text-white/85">
          {own.map((f) => <p key={f.id} className="truncate" title={`${f.label}: ${f.text}`}><span className="text-white/65">{f.label}:</span> {f.text}</p>)}
        </div>
      )}

      {(done || due || task.comment_count > 0 || task.attachment_count > 0 || task.recurring_pattern) && (
        <div className={cn("flex items-center gap-2.5 text-white/75", compact ? "mt-1.5 text-[10px]" : "mt-2 text-[11.5px]")}>
          {done && <span className="inline-flex items-center gap-1 font-medium text-emerald-300"><FontAwesomeIcon icon={faCircleCheck} className="h-3 w-3" />Completed</span>}
          {due && <span className="truncate">{due}</span>}
          <span className="ml-auto flex items-center gap-2.5">
            {task.recurring_pattern && <FontAwesomeIcon icon={faRepeat} className="h-3 w-3" title="Repeats" />}
            {task.comment_count > 0 && (
              <span className="inline-flex items-center gap-1"><FontAwesomeIcon icon={faComment} className="h-3 w-3" />{task.comment_count}</span>
            )}
            {task.attachment_count > 0 && (
              <span className="inline-flex items-center gap-1"><FontAwesomeIcon icon={faPaperclip} className="h-3 w-3" />{task.attachment_count}</span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
