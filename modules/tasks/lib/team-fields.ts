import type { TaskStatus } from "../types";

/**
 * What a team's tasks contain: built-in fields can be switched off and own fields added.
 * The same setup drives Add Task, the task view, the table and the board cards.
 * Title, brand, team, status, assignee and the main file are always there.
 */
export type ToggleField = "description" | "brief" | "reference" | "type" | "priority" | "planned" | "deadline" | "repeat";
export type CustomFieldType = "text" | "number" | "date" | "select" | "checkbox";
export interface CustomField { id: string; label: string; type: CustomFieldType; options?: string[] }
export interface TeamFields { hidden: ToggleField[]; custom: CustomField[]; show_changes: boolean;
  /** Members may create tasks for every team (e.g. brand managers handing out work). */
  any_team?: boolean }
export type CustomValue = string | number | boolean | null;
export type CustomValues = Record<string, CustomValue>;

export const TOGGLE_FIELDS: { id: ToggleField; label: string }[] = [
  { id: "type", label: "Type" },
  { id: "priority", label: "Priority" },
  { id: "planned", label: "Schedule" },
  { id: "deadline", label: "Deadline" },
  { id: "repeat", label: "Repeat" },
  { id: "description", label: "Description" },
  { id: "brief", label: "Brief" },
  { id: "reference", label: "References" },
];
export const CUSTOM_FIELD_TYPES: { id: CustomFieldType; label: string }[] = [
  { id: "text", label: "Text" },
  { id: "number", label: "Number" },
  { id: "date", label: "Date" },
  { id: "select", label: "Dropdown" },
  { id: "checkbox", label: "Yes / No" },
];
export const DEFAULT_TEAM_FIELDS: TeamFields = { hidden: [], custom: [], show_changes: true };
export const MAX_CUSTOM_FIELDS = 20;

/** Reads a stored or submitted setup, dropping anything that is not valid. */
export function readTeamFields(raw: unknown): TeamFields {
  if (!raw || typeof raw !== "object") return DEFAULT_TEAM_FIELDS;
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const custom: CustomField[] = [];
  for (const f of (Array.isArray(r.custom) ? r.custom : []) as Partial<CustomField>[]) {
    const label = typeof f?.label === "string" ? f.label.trim().slice(0, 40) : "";
    if (!label || typeof f.id !== "string" || !/^[\w-]{1,40}$/.test(f.id) || seen.has(f.id)) continue;
    if (!CUSTOM_FIELD_TYPES.some((t) => t.id === f.type)) continue;
    seen.add(f.id);
    const field: CustomField = { id: f.id, label, type: f.type! };
    if (f.type === "select") {
      field.options = [...new Set((Array.isArray(f.options) ? f.options : []).filter((o): o is string => typeof o === "string").map((o) => o.trim().slice(0, 60)).filter(Boolean))].slice(0, 30);
    }
    custom.push(field);
    if (custom.length === MAX_CUSTOM_FIELDS) break;
  }
  return {
    hidden: TOGGLE_FIELDS.map((t) => t.id).filter((id) => Array.isArray(r.hidden) && r.hidden.includes(id)),
    custom,
    show_changes: r.show_changes !== false,
    ...(r.any_team === true ? { any_team: true } : {}),
  };
}

/** A problem with a submitted setup, or null. */
export function teamFieldsError(raw: unknown): string | null {
  const list = ((raw as { custom?: Partial<CustomField>[] } | null)?.custom ?? []);
  if (!Array.isArray(list)) return "Invalid fields";
  if (list.length > MAX_CUSTOM_FIELDS) return `A team can have up to ${MAX_CUSTOM_FIELDS} own fields`;
  const names = new Set<string>();
  for (const f of list) {
    const label = typeof f?.label === "string" ? f.label.trim() : "";
    if (!label) return "Give every field a name";
    if (names.has(label.toLowerCase())) return `There are two fields called "${label}"`;
    names.add(label.toLowerCase());
    if (f.type === "select" && !(Array.isArray(f.options) && f.options.some((o) => typeof o === "string" && o.trim()))) return `Add choices for "${label}"`;
  }
  return null;
}

/** Cleans one value for its field; undefined = not a valid value. */
export function cleanCustomValue(field: CustomField, v: unknown): CustomValue | undefined {
  if (v === null || v === undefined || v === "") return null;
  switch (field.type) {
    case "text": return typeof v === "string" ? v.trim().slice(0, 500) || null : undefined;
    case "number": { const n = Number(v); return typeof v !== "boolean" && Number.isFinite(n) ? n : undefined; }
    case "date": return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined;
    case "select": return typeof v === "string" && !!field.options?.includes(v) ? v : undefined;
    case "checkbox": return typeof v === "boolean" ? v : undefined;
  }
}

/** The value as text ("" when empty). */
export function customValueText(field: CustomField, v: CustomValue | undefined, locale = "en-IN"): string {
  if (v === null || v === undefined || v === "") return "";
  if (field.type === "checkbox") return v ? "Yes" : "No";
  if (field.type === "date") return new Date(`${v}T00:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" });
  return String(v);
}

/** Statuses a task can be given: "Client Changes" only where the team uses it (or the task is already there). */
export const statusAllowed = (f: TeamFields, s: TaskStatus, current?: TaskStatus) => s !== "client_changes" || f.show_changes || current === s;
