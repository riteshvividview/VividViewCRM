import { dateLocale } from "@/lib/user-prefs";
import type { TaskActivityEntry, TaskMember, TaskStatus, TaskPriority } from "../types";
import { STATUS_CONFIG, PRIORITY_CONFIG } from "../types";

// Internal bookkeeping fields never shown in the activity feed.
const HIDDEN_FIELDS = new Set(["updated_at", "board_id", "board_column_id", "completed_at", "position", "started_at", "assignee_id", "assignee_name"]);

function describeUpdate(newValue: Record<string, unknown>, metadata?: Record<string, unknown> | null): string[] {
  const parts: string[] = [];
  for (const [field, value] of Object.entries(newValue)) {
    if (HIDDEN_FIELDS.has(field)) continue;
    switch (field) {
      case "status":
        parts.push(`changed the task status to ${(metadata?.column_name as string) ?? STATUS_CONFIG[value as TaskStatus]?.label ?? value}`);
        break;
      case "planned_date": {
        const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });
        const from = metadata?.from_planned_date as string | null | undefined;
        if (!value) parts.push("moved the task to the waiting list");
        else if (from) parts.push(`rescheduled the task from ${day(from)} to ${day(value as string)}`);
        else parts.push(`scheduled the task for ${day(value as string)}`);
        break;
      }
      case "type_id":
        parts.push(`changed the type${metadata?.type_name ? ` to ${metadata.type_name}` : ""}`);
        break;
      case "project_id":
        parts.push("moved the task to another brand");
        break;
      case "changes_count":
        parts.push(`set client changes to ${value}`);
        break;
      case "custom_fields":
        if (metadata?.custom_text) parts.push(String(metadata.custom_text));
        break;
      case "color":
        parts.push("changed the colour");
        break;
      case "priority":
        parts.push(`changed priority to ${PRIORITY_CONFIG[value as TaskPriority]?.label ?? value}`);
        break;
      case "due_date":
        parts.push(value ? `set the deadline to ${new Date(value as string).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}` : "removed the deadline");
        break;
      case "title":
        parts.push(`renamed the task to "${value}"`);
        break;
      case "description":
        parts.push("updated the description");
        break;
      case "estimated_hours":
        parts.push(value != null ? `set estimated time to ${value}h` : "cleared the estimated time");
        break;
      case "actual_hours":
        parts.push(`logged ${value}h`);
        break;
      case "start_date":
        parts.push(value ? `set start date to ${new Date(value as string).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}` : "cleared the start date");
        break;
      case "story_points":
        parts.push(`set story points to ${value}`);
        break;
      case "recurring_pattern":
        parts.push(value ? `set this task to repeat ${value}` : "removed the recurrence");
        break;
      case "sub_tasks":
        parts.push("updated the sub-tasks");
        break;
      case "tags":
        parts.push("updated the tags");
        break;
      case "completed_at":
        break;
      default:
        parts.push(`updated ${field.replace(/_/g, " ")}`);
    }
  }
  return parts;
}

/** Whether this entry put the task on hold or resumed it. */
export function holdChange(entry: TaskActivityEntry): "held" | "resumed" | null {
  if (entry.action !== "updated") return null;
  return entry.new_value?.on_hold ? "held" : entry.new_value?.resumed ? "resumed" : null;
}

export function formatActivity(entry: TaskActivityEntry, profiles: Record<string, TaskMember>): string {
  const actor = profiles[entry.actor_id]?.full_name ?? "Someone";
  switch (entry.action) {
    case "created":
      return `${actor} created this task`;
    case "updated": {
      const hold = holdChange(entry);
      if (hold) return hold === "held" ? `${actor} put this task on hold` : `${actor} resumed this task`;
      if (entry.metadata?.reopened) return `${actor} reopened the task`;
      if (entry.metadata?.completed) return `${actor} completed this task`;
      const parts = describeUpdate((entry.new_value ?? {}) as Record<string, unknown>, entry.metadata as Record<string, unknown> | null);
      return parts.length > 0 ? `${actor} ${parts.join(" and ")}` : `${actor} updated this task`;
    }
    case "assignee_added": {
      const ids = (entry.new_value?.user_ids ?? []) as string[];
      const names = ids.map((uid) => profiles[uid]?.full_name ?? "someone").join(", ");
      return `${actor} assigned ${names || "someone"}`;
    }
    case "assignee_removed": {
      const uid = entry.new_value?.user_id as string | undefined;
      return `${actor} removed ${uid ? (profiles[uid]?.full_name ?? "someone") : "someone"} from assignees`;
    }
    case "attachment_added": {
      const files = ((entry.metadata?.files ?? []) as string[]).join(", ");
      const kind = entry.metadata?.kind as string | undefined;
      if (kind === "main") return `${actor} submitted the main file ${files}`.trim();
      return `${actor} added ${kind === "brief" ? "a brief file" : kind === "reference" ? "a reference" : "a file"}${files ? `: ${files}` : ""}`;
    }
    case "restored":
      return `${actor} restored the task from the trash`;
    case "files_moved": {
      const n = Number(entry.metadata?.count ?? 0);
      return `${actor} moved ${n} file${n === 1 ? "" : "s"} to the new brand / team folder`;
    }
    // Changes the CEO made in Storage.
    case "storage_removed": {
      const files = (entry.metadata?.files ?? []) as string[];
      const n = Number(entry.metadata?.count ?? files.length);
      return `${actor} deleted ${n === 1 ? files[0] ?? "a file" : `${n} files`} from storage`;
    }
    case "storage_renamed":
      return `${actor} renamed a file to ${String(entry.metadata?.to ?? "a new name")}`;
    case "storage_moved": {
      const n = Number(entry.metadata?.count ?? 1);
      return `${actor} moved ${n === 1 ? "a file" : `${n} files`} to ${String(entry.metadata?.to ?? "another folder")} in storage`;
    }
    case "label_added":
      return `${actor} added the "${entry.new_value?.label_name ?? "label"}" label`;
    case "label_removed":
      return `${actor} removed the "${entry.new_value?.label_name ?? "label"}" label`;
    default:
      return `${actor} ${entry.action.replace(/_/g, " ")}`;
  }
}
