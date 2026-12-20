/**
 * Two kinds of people who don't follow the usual attendance rules. HR sets both in "Edit employee".
 * - No timings (time_type): full salary without clocking in, such as the CEOs. Only unpaid leave lowers it.
 * - Freelancer (employment_type): kept in the records, but has no attendance, leave or salary here.
 */
export const NO_TIMINGS = "no_timings";
export const FREELANCER = "freelancer";

type Person = { employment_type?: string | null; time_type?: string | null };
export const isFreelancer = (p: Person | null | undefined) => p?.employment_type === FREELANCER;
export const hasNoTimings = (p: Person | null | undefined) => p?.time_type === NO_TIMINGS;

/** Query filter for `.or()`: everyone who isn't a freelancer (an empty type counts as staff). */
export const NOT_FREELANCER = `employment_type.is.null,employment_type.neq.${FREELANCER}`;
