import type { CustomValues, TeamFields } from "./lib/team-fields";

/** "waiting" is shown as In Review. */
export type TaskStatus = "todo" | "in_progress" | "waiting" | "client_changes" | "done";
export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";

/** Bordio task "Type" — its colour paints the whole card. */
export interface TaskType {
  id: string;
  name: string;
  color: string;
  position: number;
}
export type LinkedEntityType = "lead" | "deal" | "contact" | "company" | null;
export type RecurringPattern = "daily" | "workdays" | "weekly" | "biweekly" | "monthly" | "yearly" | null;

export const RECURRING_OPTIONS: { value: Exclude<RecurringPattern, null>; label: string }[] = [
  { value: "daily", label: "Every day" },
  { value: "workdays", label: "Every workday (Mon–Fri)" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];

/** Bordio-style task colours (card accent). */
export const TASK_COLORS = ["#ef4444", "#f97316", "#f59e0b", "#10b981", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899", "#64748b"];

/** A custom status column of a project board. */
export interface BoardColumn {
  id: string;
  board_id: string;
  name: string;
  color: string | null;
  position: number;
  status_key: TaskStatus;
  is_done_column: boolean;
}

export interface TimeBlock {
  id: string;
  task_id: string;
  user_id: string | null;
  start_at: string;
  end_at: string;
  task?: { id: string; title: string; status: TaskStatus; color: string | null; priority: TaskPriority; project: { id: string; name: string; color: string | null } | null } | null;
}

/** The three file sections of a task, plus media sent in chat. */
export type TaskFileKind = "brief" | "reference" | "main" | "chat";

export interface TaskAttachment {
  id: string;
  kind: TaskFileKind;
  /** Set when the reference was pasted as a link instead of uploaded. */
  link_url: string | null;
  /** Set when the stored file was removed by the 30-day retention rule. */
  purged_at: string | null;
  file_name: string;
  size_bytes: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  created_at: string;
  url: string | null;
  /** Link that saves the file instead of opening it. */
  download_url?: string | null;
}

export interface SubTask {
  id: string;
  title: string;
  checked: boolean;
}

/** A workspace member, used for assignees/reporter/pickers. */
export interface TaskMember {
  id: string;
  full_name: string;
  avatar_url: string | null;
  /** super_admin = CEO (never assignable), team_lead, hr, employee. */
  role?: string;
  /** Switched-off account: the name stays on old work, but nobody can pick this person. */
  disabled?: boolean;
}

/** People who do tasks: active accounts, except CEOs. */
export const canBeAssigned = (m: TaskMember) => m.role !== "super_admin" && !m.disabled;

/** A persisted comment from /api/tasks/[id]/comments. */
export interface TaskComment {
  id: string;
  task_id: string;
  body: string;
  author: TaskMember | null;
  parent_comment_id: string | null;
  edited_at: string | null;
  created_at: string;
}

export type TaskActivityAction =
  | "created" | "updated" | "assignee_added" | "assignee_removed" | "label_added" | "label_removed";

/** A persisted entry from task_activity_log, via /api/tasks/[id]/activity. */
export interface TaskActivityEntry {
  id: string;
  action: TaskActivityAction | string;
  field_name: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  old_value: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  new_value: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  metadata: any;
  actor_id: string;
  created_at: string;
}

export interface TaskLabel {
  id: string;
  name: string;
  color: string;
}

export interface TaskProjectRef {
  id: string;
  name: string;
  color: string | null;
  key?: string | null;
}

export interface TaskBoardRef {
  id: string;
  name: string;
}

/** A project as listed in "All projects" — from /api/tasks/projects. */
export interface TaskProjectListItem {
  id: string;
  name: string;
  description: string | null;
  status: string;
  color: string | null;
  icon: string | null;
  team_id: string | null;
  archived_at: string | null;
  owner_id?: string | null;
  key?: string | null;
  task_count?: number;
  open_count?: number;
  people_count?: number;
}

/** A workspace team, used for "assign to a team" pickers. */
export interface TaskTeam {
  id: string;
  name: string;
  color?: string | null;
  member_ids: string[];
  /** Which fields this team's tasks have. */
  task_fields?: TeamFields;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  /** @deprecated kept for backward compatibility — use `assignees` */
  assignee_id: string | null;
  /** @deprecated kept for backward compatibility — use `assignees` */
  assignee_name: string | null;
  assignees: TaskMember[];
  reporter: TaskMember | null;
  labels: TaskLabel[];
  linked_entity_type: LinkedEntityType;
  linked_entity_id: string | null;
  linked_entity_name: string | null;
  parent_task_id: string | null;
  sub_tasks: SubTask[];
  recurring_pattern: RecurringPattern;
  tags: string[];
  project_id: string | null;
  board_id: string | null;
  board_column_id: string | null;
  /** The day the task is planned for in the weekly planner (null = waiting list). */
  planned_date: string | null;
  color: string | null;
  recurrence_parent_id: string | null;
  type_id: string | null;
  type: { id: string; name: string; color: string } | null;
  /** Sequential number in the workspace, shown as KEY-123. */
  number: number | null;
  comment_count: number;
  attachment_count: number;
  /** A task can only be completed once it has a main file. */
  has_main_file: boolean;
  /** The one team this task belongs to; only its members (and leads) see it. Null = everyone. */
  team_id: string | null;
  team: { id: string; name: string; color: string | null } | null;
  /** False when the task is only viewable (another team's task seen from the Brands tab). */
  can_edit?: boolean;
  /** False when the caller may read the chat but not write in it (Brands tab, outside the task's team). */
  can_chat?: boolean;
  brief_note: string | null;
  reference_note: string | null;
  main_note: string | null;
  /** On hold: when, by whom and why (null = not on hold). Leads hold it; its team can resume it. */
  hold_at?: string | null;
  hold_by?: string | null;
  hold_reason?: string | null;
  /** How many times the client asked for changes. */
  changes_count?: number;
  /** Values of the team's own fields, by field id. */
  custom_fields?: CustomValues;
  project: TaskProjectRef | null;
  board: TaskBoardRef | null;
  position: number;
  story_points: number | null;
  start_date: string | null;
  estimated_hours: number | null;
  actual_hours: number | null;
  started_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  workspace_id: string | null;
  created_at: string;
  updated_at: string;
}

export const STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; bg: string; border: string; dot: string }> = {
  todo:        { label: "To Do",       color: "text-slate-600 dark:text-slate-400",   bg: "bg-slate-100 dark:bg-slate-800",          border: "border-slate-300 dark:border-slate-700",  dot: "bg-slate-400" },
  in_progress: { label: "In Progress", color: "text-blue-700 dark:text-blue-400",     bg: "bg-blue-50 dark:bg-blue-950/40",           border: "border-blue-200 dark:border-blue-800",    dot: "bg-blue-500" },
  client_changes: { label: "Client Changes", color: "text-violet-700 dark:text-violet-400", bg: "bg-violet-50 dark:bg-violet-950/40",     border: "border-violet-200 dark:border-violet-800", dot: "bg-violet-500" },
  waiting:     { label: "In Review",   color: "text-amber-700 dark:text-amber-400",   bg: "bg-amber-50 dark:bg-amber-950/40",         border: "border-amber-200 dark:border-amber-800",  dot: "bg-amber-400" },
  done:        { label: "Done",        color: "text-emerald-700 dark:text-emerald-400", bg: "bg-emerald-50 dark:bg-emerald-950/40",  border: "border-emerald-200 dark:border-emerald-800", dot: "bg-emerald-500" },
};

export const PRIORITY_CONFIG: Record<TaskPriority, { label: string; color: string; bg: string; border: string }> = {
  none:   { label: "None",   color: "text-muted-foreground", bg: "bg-transparent",                 border: "border-l-transparent" },
  low:    { label: "Low",    color: "text-slate-500",   bg: "bg-slate-100 dark:bg-slate-800",        border: "border-l-slate-300" },
  medium: { label: "Medium", color: "text-blue-600",    bg: "bg-blue-50 dark:bg-blue-950/30",        border: "border-l-blue-400" },
  high:   { label: "High",   color: "text-amber-600",   bg: "bg-amber-50 dark:bg-amber-950/30",      border: "border-l-amber-500" },
  urgent: { label: "Urgent", color: "text-red-600",     bg: "bg-red-50 dark:bg-red-950/30",          border: "border-l-red-500" },
};

/** A person's own task: assigned to them, or created by them with nobody on it yet. */
export const isMine = (t: Task, userId: string | null | undefined) =>
  !!userId && (t.assignees.some((a) => a.id === userId) || (!t.assignees.length && t.created_by === userId));
