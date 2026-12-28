/** Notice period that applies on a day: the probation one until probation ends, then the normal one. */
export function noticeDays(e: { probation_end_date?: string | null; probation_notice_days?: number | null; notice_period_days?: number | null }, today = new Date().toISOString().slice(0, 10)) {
  const inProbation = !!e.probation_end_date && today <= e.probation_end_date;
  return { days: inProbation ? e.probation_notice_days || 7 : e.notice_period_days || 30, inProbation };
}
