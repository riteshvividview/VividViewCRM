"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faSpinner } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Task, TaskMember } from "../types";
import { AssigneeAvatar } from "./assignee-picker";
import { PeopleList } from "./people-list";

/**
 * "Created by" of an open task. The CEO and team leads can pick someone else, also on a
 * completed or held task: so the trigger is not a <button>, which the locked fields switch off.
 */
export function CreatorPicker({ task, members, currentUserId, editable, onChanged }: {
  task: Task; members: TaskMember[]; currentUserId: string | null; editable: boolean; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const shown = task.reporter ? <><AssigneeAvatar member={task.reporter} size="xs" /><span className="truncate">{task.reporter.id === currentUserId ? "Me" : task.reporter.full_name}</span></> : "—";
  if (!editable) return <span className="flex min-w-0 items-center gap-2 px-2 text-[13px] font-medium">{shown}</span>;

  async function pick(userId: string) {
    setOpen(false);
    if (userId === task.created_by || saving) return;
    setSaving(true);
    try {
      const r = await fetch(`/api/tasks/${task.id}/creator`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user_id: userId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) toast.error(j.error ?? "Could not change it");
      onChanged();
    } catch { toast.error("Could not change it"); } finally { setSaving(false); }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <span role="button" tabIndex={0} data-always-on aria-label="Change who created this task" title="Change who created this task"
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); } }}
          className="flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded px-2 text-[13px] font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted">
          {shown}{saving && <FontAwesomeIcon icon={faSpinner} spin className="h-3 w-3 text-muted-foreground" />}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-0" data-always-on>
        <PeopleList people={members.filter((m) => !m.disabled)} selected={new Set(task.created_by ? [task.created_by] : [])} meId={currentUserId} onToggle={pick} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
