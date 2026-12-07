"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown, faChevronUp, faPlus, faTrashCan } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { CUSTOM_FIELD_TYPES, MAX_CUSTOM_FIELDS, TOGGLE_FIELDS, type CustomField, type CustomFieldType, type TeamFields } from "../lib/team-fields";

/** Choose what a team's Add Task shows: switch standard fields on or off and add own ones. */
export function TeamFieldsEditor({ value, onChange, savedIds }: {
  value: TeamFields; onChange: (v: TeamFields) => void;
  /** Fields that already exist: tasks may hold values, so their kind is fixed. */
  savedIds: string[];
}) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const setField = (id: string, patch: Partial<CustomField>) => onChange({ ...value, custom: value.custom.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const move = (i: number, by: number) => { const c = [...value.custom]; [c[i], c[i + by]] = [c[i + by], c[i]]; onChange({ ...value, custom: c }); };
  const remove = (f: CustomField) => {
    if (savedIds.includes(f.id) && !window.confirm(`Remove "${f.label}"? What people filled in will no longer show on this team's tasks.`)) return;
    onChange({ ...value, custom: value.custom.filter((x) => x.id !== f.id) });
  };
  const add = () => {
    const id = crypto.randomUUID();
    setFocusId(id);
    onChange({ ...value, custom: [...value.custom, { id, label: "", type: "text" }] });
  };

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <p className="text-sm font-medium">Add Task fields</p>
        <p className="mb-2 text-xs text-muted-foreground">The table and board follow these.</p>
        <div className="grid grid-cols-2 gap-x-5 gap-y-1 rounded-lg border px-3 py-2">
          {TOGGLE_FIELDS.map((f) => (
            <label key={f.id} className="flex h-8 cursor-pointer items-center justify-between gap-2 text-[13px]">
              {f.label}
              <Switch aria-label={f.label} checked={!value.hidden.includes(f.id)} onCheckedChange={(on) => onChange({ ...value, hidden: on ? value.hidden.filter((h) => h !== f.id) : [...value.hidden, f.id] })} />
            </label>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">Brand, team, status, assignee and main file are always on.</p>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Own fields</p>
        <div className="space-y-2">
          {value.custom.map((f, i) => (
            <div key={f.id} className="rounded-lg border p-2">
              <div className="flex items-center gap-1.5">
                <Input autoFocus={focusId === f.id} value={f.label} maxLength={40} placeholder="Field name" aria-label="Field name" className="h-8 min-w-0 flex-1 text-[13px]" onChange={(e) => setField(f.id, { label: e.target.value })} />
                <Select value={f.type} disabled={savedIds.includes(f.id)} onValueChange={(t) => setField(f.id, { type: t as CustomFieldType })}>
                  <SelectTrigger aria-label="Field kind" className="h-8 w-[110px] shrink-0 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>{CUSTOM_FIELD_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
                <span className="flex shrink-0 items-center">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="px-1 text-muted-foreground hover:text-foreground disabled:opacity-30"><FontAwesomeIcon icon={faChevronUp} className="block h-2.5 w-2.5" /></button>
                  <button type="button" aria-label="Move down" disabled={i === value.custom.length - 1} onClick={() => move(i, 1)} className="px-1 text-muted-foreground hover:text-foreground disabled:opacity-30"><FontAwesomeIcon icon={faChevronDown} className="block h-2.5 w-2.5" /></button>
                </span>
                <button type="button" aria-label={`Remove ${f.label || "field"}`} title="Remove" onClick={() => remove(f)} className="shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-red-600">
                  <FontAwesomeIcon icon={faTrashCan} className="h-3 w-3" />
                </button>
              </div>
              {f.type === "select" && (
                <Input value={(f.options ?? []).join(",")} placeholder="Choices, separated by commas" aria-label={`Choices for ${f.label}`} className="mt-1.5 h-8 text-[13px]"
                  onChange={(e) => setField(f.id, { options: e.target.value.split(",") })} />
              )}
            </div>
          ))}
        </div>
        {value.custom.length < MAX_CUSTOM_FIELDS && (
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={add}>
            <FontAwesomeIcon icon={faPlus} className="mr-1.5 h-3 w-3" />Add field
          </Button>
        )}
      </div>

      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2">
        <span>
          <span className="block text-[13px] font-medium">Client changes</span>
          <span className="block text-xs text-muted-foreground">A board column, and a Changes number in the table.</span>
        </span>
        <Switch aria-label="Client changes" checked={value.show_changes} onCheckedChange={(on) => onChange({ ...value, show_changes: on })} />
      </label>

      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2">
        <span>
          <span className="block text-[13px] font-medium">Create tasks for any team</span>
          <span className="block text-xs text-muted-foreground">Members can give work to every team, not only this one.</span>
        </span>
        <Switch aria-label="Create tasks for any team" checked={!!value.any_team} onCheckedChange={(on) => onChange({ ...value, any_team: on })} />
      </label>
    </div>
  );
}
