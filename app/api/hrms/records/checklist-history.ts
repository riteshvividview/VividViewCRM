export type ChecklistTask = {
  kind: string;
  lifecycle_exit_id?: string;
  employee_id: string;
  due_date?: string;
  title: string;
  created_at?: string;
};
type Period = {
  id: string;
  employee_id: string;
  last_working_day: string;
  employment_started_on: string | null;
  next_joined_on: string;
};
export function previousEmployment(task: ChecklistTask, exits: Period[]) {
  const history = exits.filter((e) => e.employee_id === task.employee_id);
  if (task.kind === "offboarding") return history.find((e) => e.id === task.lifecycle_exit_id);
  if (task.kind !== "onboarding" || !task.due_date) return;
  // SQL 78 schedules its rehire review on the joining date. For manual tasks require
  // both creation and due date inside the same known, completed service period.
  const due = task.due_date;
  const created = task.created_at
    ? new Date(Date.parse(task.created_at) + 19800000).toISOString().slice(0, 10)
    : "";
  const periods = history.filter(
    (e) =>
      e.employment_started_on &&
      due >= e.employment_started_on &&
      due <= e.last_working_day &&
      (task.title === "Review rehire salary, access and leave balances"
        ? due === e.employment_started_on && history.some((p) => p.next_joined_on === due)
        : created >= e.employment_started_on && created <= e.last_working_day),
  );
  return periods.length === 1 ? periods[0] : undefined;
}
