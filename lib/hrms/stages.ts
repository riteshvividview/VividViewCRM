/**
 * Where the CEO puts someone: intern, probation or permanent, full or part time.
 * Stored as employment_type + in_probation, so leave, payroll and Keka keep working as before.
 */
export const STAGES = [
  { value: "intern", label: "Intern - Full time", employment_type: "intern", in_probation: false },
  { value: "probation_full", label: "Probation - Full time", employment_type: "full_time", in_probation: true },
  { value: "probation_part", label: "Probation - Part time", employment_type: "part_time", in_probation: true },
  { value: "permanent_full", label: "Permanent - Full time", employment_type: "full_time", in_probation: false },
  { value: "permanent_part", label: "Permanent - Part time", employment_type: "part_time", in_probation: false },
  { value: "contract", label: "Contract", employment_type: "contract", in_probation: false },
  { value: "freelancer", label: "Freelancer", employment_type: "freelancer", in_probation: false },
] as const;
export type Stage = (typeof STAGES)[number]["value"];

export const stageInfo = (v: unknown) => STAGES.find((s) => s.value === v) ?? null;

export function stageOf(e: { employment_type?: string | null; in_probation?: boolean | null }): Stage {
  const t = e.employment_type ?? "full_time";
  if (t === "intern") return "intern";
  if (t === "contract") return "contract";
  if (t === "freelancer") return "freelancer";
  const part = t === "part_time";
  return e.in_probation ? (part ? "probation_part" : "probation_full") : (part ? "permanent_part" : "permanent_full");
}

/** Probation is 3 months from the joining date (HR rules): the day before the same date 3 months on. */
export function probationEnd(joined: string): string {
  const d = new Date(joined.slice(0, 10) + "T00:00:00Z");
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 3, 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
