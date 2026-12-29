import type { Notification } from "./types";

/** Page that shows an HRMS notification's subject (null when it isn't an HRMS one). */
const HRMS_PAGES: Record<string, string> = {
  hrms_expenses: "/dashboard/hrms/expenses",
  hrms_onboarding: "/dashboard/hrms/employees/new",
  attendance_reason: "/dashboard/hrms/attendance?tab=team",
  hrms_loans: "/dashboard/hrms/loans",
  hrms_tickets: "/dashboard/hrms/helpdesk",
  hrms_exits: "/dashboard/hrms/exits",
  "hrms_comp-offs": "/dashboard/hrms/comp-off",
  "hrms_tax-declarations": "/dashboard/hrms/tax",
  hrms_announcements: "/dashboard/hrms/announcements",
  hrms_feedback: "/dashboard/hrms/praise",
  hrms_reviews: "/dashboard/hrms/reviews",
  attendance_correction: "/dashboard/hrms/attendance?tab=corrections",
  my_hr_profile: "/dashboard/hrms/me",
  ceo_question: "/dashboard/hrms/questions",
  dev_question: "/dashboard/actions/dev?tab=questions",
  attendance_monthly_processing: "/dashboard/hrms/attendance/automation",
  attendance: "/dashboard/hrms/attendance",
  attendance_half_day: "/dashboard/hrms/attendance",
  leave_balance: "/dashboard/hrms/leaves",
};

export function hrmsNotificationHref(n: Pick<Notification, "type" | "entity_type" | "entity_id">): string | null {
  if (n.entity_type === "hr_employee_status" && n.entity_id) return `/dashboard/hrms/employees/${n.entity_id}?status=1`;
  if (n.entity_type === "leave_application") return `/dashboard/hrms/leaves${n.entity_id ? `?request=${n.entity_id}` : ""}`;
  return HRMS_PAGES[n.entity_type ?? ""] ?? (n.type.startsWith("leave") ? "/dashboard/hrms/leaves" : null);
}
