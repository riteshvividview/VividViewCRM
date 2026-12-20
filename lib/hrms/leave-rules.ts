/** The company's leave rules, used for leave types that come from Keka. Everything can be changed later in Leave types. */
export const LEAVE_RULES: { kind: string; match: RegExp; set: Record<string, unknown> }[] = [
  { kind: "unpaid", match: /unpaid|loss of pay|lop/i, set: { days_per_year: 0, is_paid: false, accrual_type: "annual_upfront" } },
  { kind: "casual", match: /casual/i, set: { days_per_year: 12, accrual_type: "per_cycle", min_advance_notice_days: 2 } },
  { kind: "sick", match: /sick/i, set: { days_per_year: 12, accrual_type: "per_cycle" } },
  { kind: "menstrual", match: /menstru|period/i, set: { days_per_year: 12, accrual_type: "per_cycle", applicable_gender: "female_only" } },
  { kind: "floater", match: /float/i, set: { days_per_year: 3, accrual_type: "annual_upfront" } },
  {
    kind: "paid", match: /\b(paid|earned|privilege)\b/i,
    set: { days_per_year: 12, accrual_type: "monthly_accrual", overflow_unpaid: true, max_per_cycle: 3, long_leave_days: 5, long_leaves_per_year: 1, encashable: true },
  },
];

/**
 * Keka wrote an "unpaid leave" by itself for every day without enough hours ("Leave deducted as no attendance logged...").
 * They are kept as history. They are not requests, and here the attendance itself decides what is unpaid.
 */
export const AUTO_DEDUCTION = "Leave deducted as";
/** Supabase .or() filter: everything except those automatic deductions. */
export const REAL_LEAVE = `reason.is.null,reason.not.ilike."${AUTO_DEDUCTION}%"`;

export const leaveKind = (name: string) => LEAVE_RULES.find((r) => r.match.test(name)) ?? null;
