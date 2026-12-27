/**
 * The company's monthly cycle (HRMS > Settings). With a start day of 26, the "December"
 * cycle runs from 26 November to 25 December. Start day 1 is the plain calendar month.
 * Payroll, attendance months and leave all use it. Dates are YYYY-MM-DD.
 */
export interface CycleRules {
  startDay: number;
  /** Joining on or before this day of a cycle gives that cycle's leave. */
  joinerDays: number;
  /** When set (e.g. 15): joining on or before this day of the cycle's month gives that cycle's leave. Replaces joinerDays. */
  joinerDay?: number;
}
export interface Cycle { year: number; month: number; from: string; to: string }

export const DEFAULT_CYCLE: CycleRules = { startDay: 1, joinerDays: 10 };

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

export function cycleRange(year: number, month: number, startDay: number): Cycle {
  return startDay > 1
    ? { year, month, from: iso(year, month - 2, startDay), to: iso(year, month - 1, startDay - 1) }
    : { year, month, from: iso(year, month - 1, 1), to: iso(year, month, 0) };
}

/** The cycle a date falls in. */
export function cycleOf(date: string, startDay: number): Cycle {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (startDay > 1 && d >= startDay) return m === 12 ? cycleRange(y + 1, 1, startDay) : cycleRange(y, m + 1, startDay);
  return cycleRange(y, m, startDay);
}

export const nextDay = (date: string, by = 1) => {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return iso(y, m - 1, d + by);
};

/** Inclusive number of days. */
export const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;

/** First cycle a new joiner gets leave for. */
export function firstLeaveCycle(joined: string, rules: CycleRules): Cycle {
  const c = cycleOf(joined, rules.startDay);
  if (rules.joinerDay && rules.joinerDay > 0) {
    const cutoff = `${c.to.slice(0, 8)}${String(rules.joinerDay).padStart(2, "0")}`;
    return joined.slice(0, 10) <= cutoff ? c : cycleOf(nextDay(c.to), rules.startDay);
  }
  return daysIn(c.from, joined.slice(0, 10)) <= rules.joinerDays ? c : cycleOf(nextDay(c.to), rules.startDay);
}
