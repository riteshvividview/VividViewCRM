"use client";

import { useState } from "react";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { Plus, X, Users } from "@/components/shared/fa-icons";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PeopleList } from "./people-list";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { canBeAssigned, type TaskMember, type TaskTeam } from "../types";

function initials(name: string): string {
  return name.split(" ").map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

export function AssigneeAvatar({ member, size = "sm" }: { member: TaskMember; size?: "sm" | "xs" }) {
  const dim = size === "xs" ? "h-5 w-5" : "h-6 w-6";
  return (
    <Avatar className={cn(dim, "border border-background")}>
      {member.avatar_url && <AvatarImage src={member.avatar_url} alt={member.full_name} />}
      <AvatarFallback className="text-[10px]">{initials(member.full_name)}</AvatarFallback>
    </Avatar>
  );
}

/** Compact overlapping avatar stack for table/board cards. */
export function AssigneeStack({ members, max = 3 }: { members: TaskMember[]; max?: number }) {
  if (members.length === 0) return <span className="text-xs text-muted-foreground">Unassigned</span>;
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <div className="flex items-center -space-x-1.5">
      {shown.map((m) => <AssigneeAvatar key={m.id} member={m} size="xs" />)}
      {extra > 0 && (
        <div className="h-5 w-5 rounded-full bg-muted border border-background flex items-center justify-center text-[10px] font-medium text-muted-foreground">
          +{extra}
        </div>
      )}
    </div>
  );
}

interface AssigneePickerProps {
  value: TaskMember[];
  members: TaskMember[];
  teams?: TaskTeam[];
  onAddUsers: (userIds: string[]) => void;
  onAddTeam?: (teamId: string) => void;
  onRemove: (userId: string) => void;
  /** Placeholder shown next to the + when nobody is picked; clicking it opens the list too. */
  emptyLabel?: string;
}

/** Multi-assignee picker — pick individual members, a group of members, or expand an entire team. */
export function AssigneePicker({ value, members: allMembers, teams = [], onAddUsers, onAddTeam, onRemove, emptyLabel }: AssigneePickerProps) {
  const [open, setOpen] = useState(false);
  // CEOs and switched-off accounts are never assigned, and nobody assigns a task to themselves.
  const me = useShellProfile()?.user_id;
  const members = allMembers.filter((m) => canBeAssigned(m) && m.id !== me);
  const selectedIds = new Set(value.map((v) => v.id));

  return (
    <div
      className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-1.5", emptyLabel !== undefined && "cursor-pointer")}
      // Clicking anywhere in the field (not on a person's x) opens the list, not only the + button.
      onClick={(e) => { if (emptyLabel !== undefined && !(e.target as HTMLElement).closest("button")) setOpen(true); }}
    >
      {value.map((m) => (
        <div key={m.id} className="flex items-center gap-1.5 rounded-full bg-muted py-0.5 pl-0.5 pr-1">
          <AssigneeAvatar member={m} size="xs" />
          <span className="text-xs text-foreground">{m.full_name.split(" ")[0]}</span>
          <button type="button" onClick={() => onRemove(m.id)} title={`Remove ${m.full_name}`}
            className="flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground">
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label="Add people" className="h-6 w-6 rounded-full border border-dashed border-border">
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-0">
          <PeopleList people={members} selected={selectedIds} onToggle={(id, on) => (on ? onAddUsers([id]) : onRemove(id))} onDone={() => setOpen(false)}
            heading={
              <>
                {teams.length > 0 && (
                  <div className="max-h-40 overflow-y-auto border-b p-1">
                    <p className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Users className="h-3 w-3" />Teams</p>
                    {teams.map((t) => (
                      <button key={t.id} type="button" onClick={() => { onAddTeam?.(t.id); setOpen(false); }} className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent">
                        <span className="truncate">{t.name}</span>
                        <span className="text-xs text-muted-foreground">{t.member_ids.length}</span>
                      </button>
                    ))}
                  </div>
                )}
                <p className="flex items-center justify-between px-3 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Members
                  {value.length > 0 && (
                    <button type="button" className="text-[11px] font-normal normal-case tracking-normal hover:text-foreground" onClick={() => value.forEach((v) => onRemove(v.id))}>Clear all</button>
                  )}
                </p>
              </>
            } />
        </PopoverContent>
      </Popover>
      {value.length === 0 && emptyLabel && <span className="select-none text-[13px] text-muted-foreground">{emptyLabel}</span>}
    </div>
  );
}
