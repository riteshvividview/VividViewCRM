import type { TaskStatus } from "../types";

type Col = { id: string; name: string; status_key: TaskStatus };

/** The five columns every brand starts with, in order. Their meaning never changes. */
export const STANDARD_COLUMNS: { name: string; color: string; status_key: TaskStatus }[] = [
  { name: "To do", color: "#94a3b8", status_key: "todo" },
  { name: "In progress", color: "#3b82f6", status_key: "in_progress" },
  { name: "In review", color: "#f59e0b", status_key: "waiting" },
  { name: "Client changes", color: "#8b5cf6", status_key: "client_changes" },
  { name: "Done", color: "#10b981", status_key: "done" },
];

/** What a standard column's name stands for; undefined for a custom name. */
export const standardStatus = (name: string): TaskStatus | undefined =>
  STANDARD_COLUMNS.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.status_key;

/** A standard column that was set to count as something else ("In review" counting as Done). */
export const isBroken = (c: Col): boolean => {
  const s = standardStatus(c.name);
  return !!s && s !== c.status_key;
};

/** The only status this column may count as, or null when it can be chosen (custom columns). */
export function lockedStatus(c: Col, columns: Col[]): TaskStatus | null {
  const s = standardStatus(c.name);
  if (s) return s;
  // A renamed standard column: the board's only column for its status keeps it.
  return columns.some((x) => x.id !== c.id && x.status_key === c.status_key && !isBroken(x)) ? null : c.status_key;
}

/** The board's column for a status: the standard one first, never one that is set wrong. */
export function columnOfStatus<T extends Col>(columns: T[], status: TaskStatus): T | undefined {
  return columns.find((c) => c.status_key === status && standardStatus(c.name) === status)
    ?? columns.find((c) => c.status_key === status && !isBroken(c));
}

export const brokenMessage = (name: string) =>
  `"${name}" is set up wrong in this brand, so tasks can't move there. A team lead can fix it: open the brand's board, click the three dots on "${name}" and choose Fix.`;
