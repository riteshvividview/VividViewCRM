/** Where a clock-in or clock-out came from, for screens. Older days only have the day's `source`. */
export type PunchSource = "scanner" | "web" | "mobile" | "keka" | "manual" | "system";

const LABELS: Record<PunchSource, string> = { scanner: "Scanner", web: "ViVi", mobile: "ViVi phone", keka: "Keka", manual: "Set by HR", system: "System" };
const OLD: Record<string, PunchSource> = { biometric: "scanner", web: "web", mobile: "mobile", import: "keka", system: "system", manual: "manual" };

export function punchSource(row: { check_in_source?: string | null; check_out_source?: string | null; source?: string | null; status?: string | null; work_mode?: string | null } | null | undefined, which: "in" | "out"): PunchSource | null {
  if (!row) return null;
  const own = which === "in" ? row.check_in_source : row.check_out_source;
  const s = ((own as PunchSource) || OLD[row.source ?? ""] || null);
  // Work-from-home days are entered by HR on purpose; no "Set by HR" tag for them.
  if (s === "manual" && (row.status === "work_from_home" || row.work_mode === "work_from_home")) return null;
  return s;
}
export const sourceLabel = (s: PunchSource | null) => (s ? LABELS[s] ?? s : "");
/** The same, for staff looking at their own days: no mention of who changed it. */
export const staffSourceLabel = (s: PunchSource | null) => (s === "manual" ? "Updated" : sourceLabel(s));
