/** Where a clock-in or clock-out came from, for screens. Older days only have the day's `source`. */
export type PunchSource = "scanner" | "web" | "mobile" | "keka" | "manual" | "system";

const LABELS: Record<PunchSource, string> = { scanner: "Scanner", web: "ViVi", mobile: "ViVi phone", keka: "Keka", manual: "Set by HR", system: "System" };
const OLD: Record<string, PunchSource> = { biometric: "scanner", web: "web", mobile: "mobile", import: "keka", system: "system", manual: "manual" };

export function punchSource(row: { check_in_source?: string | null; check_out_source?: string | null; source?: string | null } | null | undefined, which: "in" | "out"): PunchSource | null {
  if (!row) return null;
  const own = which === "in" ? row.check_in_source : row.check_out_source;
  return ((own as PunchSource) || OLD[row.source ?? ""] || null);
}
export const sourceLabel = (s: PunchSource | null) => (s ? LABELS[s] ?? s : "");
