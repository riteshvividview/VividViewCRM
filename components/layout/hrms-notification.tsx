"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faCalendarPlus, faCalendarCheck, faCalendarXmark, faCalendarDays, faClock, faHourglassHalf, faFilePen,
  faUserTie, faReceipt, faBullhorn, faCircleQuestion, faFingerprint, faIdBadge,
} from "@fortawesome/free-solid-svg-icons";
import type { Notification } from "@/modules/notifications/types";
import { hrmsNotificationHref } from "@/modules/notifications/links";
import { cn } from "@/lib/utils";

export type HrmsLook = {
  section: string;
  icon: IconDefinition;
  /** Icon circle + accent bar colours. */
  tone: { bg: string; fg: string; bar: string };
  badge?: { label: string; className: string };
  action: string;
  /** Leave balances parsed from the new-month notice. */
  chips?: { name: string; days: string }[];
};

const T = {
  green: { bg: "bg-emerald-100", fg: "text-emerald-600", bar: "bg-emerald-500" },
  red: { bg: "bg-rose-100", fg: "text-rose-600", bar: "bg-rose-500" },
  amber: { bg: "bg-amber-100", fg: "text-amber-600", bar: "bg-amber-500" },
  blue: { bg: "bg-sky-100", fg: "text-sky-600", bar: "bg-sky-500" },
  violet: { bg: "bg-violet-100", fg: "text-violet-600", bar: "bg-violet-500" },
  teal: { bg: "bg-teal-100", fg: "text-teal-600", bar: "bg-teal-500" },
};

function leaveChips(body: string | null) {
  const m = body?.match(/New this month:\s*(.+?)\.\s/);
  if (!m) return undefined;
  return m[1].split(",").map((part) => {
    const x = part.trim().match(/^(.*?)\s+([\d.]+)(\s*\(.*\))?$/);
    return x ? { name: x[1].replace(/ Leave$/, ""), days: x[2] + (x[3] ? ` ${x[3].trim()}` : "") } : { name: part.trim(), days: "" };
  });
}

/** Custom look for an HRMS notification; null for anything else (tasks, CRM). */
export function hrmsLook(n: Notification): HrmsLook | null {
  const e = n.entity_type ?? "";
  const title = n.title.toLowerCase();
  if (e === "leave_balance" || (e === "" && /your leave for .* is here/.test(title))) {
    return { section: "Leaves", icon: faCalendarPlus, tone: T.green, badge: { label: "New leaves", className: "bg-emerald-100 text-emerald-800" }, action: "See balance", chips: leaveChips(n.body) };
  }
  if (e === "attendance_half_day") return { section: "Attendance", icon: faHourglassHalf, tone: T.amber, badge: { label: "Half Day", className: "bg-amber-100 text-amber-800" }, action: "Open attendance" };
  if (e === "attendance") return { section: "Attendance", icon: faClock, tone: T.blue, action: "Open attendance" };
  if (e === "leave_application" || n.type === "leave_request" || n.type === "leave_decision") {
    if (/approved/.test(title)) return { section: "Leaves", icon: faCalendarCheck, tone: T.green, badge: { label: "Approved", className: "bg-emerald-100 text-emerald-800" }, action: "Open leave" };
    if (/rejected|declined/.test(title)) return { section: "Leaves", icon: faCalendarXmark, tone: T.red, badge: { label: "Rejected", className: "bg-rose-100 text-rose-800" }, action: "Open leave" };
    if (/cancel/.test(title)) return { section: "Leaves", icon: faCalendarXmark, tone: T.red, badge: { label: "Cancelled", className: "bg-slate-100 text-slate-700" }, action: "Open leave" };
    if (n.type === "leave_request") return { section: "Leaves", icon: faCalendarDays, tone: T.violet, badge: { label: "Needs approval", className: "bg-violet-100 text-violet-800" }, action: "Review" };
    return { section: "Leaves", icon: faCalendarDays, tone: T.violet, action: "Open leave" };
  }
  if (e.startsWith("attendance_correction") || n.type.startsWith("attendance_correction")) return { section: "Attendance", icon: faFilePen, tone: T.amber, action: "Open request" };
  if (e.startsWith("attendance") || n.type === "attendance_monthly_processed") return { section: "Attendance", icon: faClock, tone: T.blue, action: "Open attendance" };
  if (e === "biometric_device") return { section: "Scanner", icon: faFingerprint, tone: T.teal, action: "Open" };
  if (e === "hrms_expenses") return { section: "Expenses", icon: faReceipt, tone: T.teal, action: "Open expense" };
  if (e === "hrms_announcements") return { section: "Announcement", icon: faBullhorn, tone: T.violet, action: "Read" };
  if (e === "ceo_question") return { section: "Questions", icon: faCircleQuestion, tone: T.violet, action: "Answer" };
  if (e === "my_hr_profile" || e === "employee") return { section: "HR profile", icon: faIdBadge, tone: T.blue, action: "Open profile" };
  if (n.type === "hr_request" || e.startsWith("hrms_") || hrmsNotificationHref(n)) return { section: "HRMS", icon: faUserTie, tone: T.violet, action: "Open" };
  return null;
}

export function HrmsIcon({ look, size = "h-8 w-8" }: { look: HrmsLook; size?: string }) {
  return (
    <span className={cn("mt-0.5 flex shrink-0 items-center justify-center rounded-xl", size, look.tone.bg)}>
      <FontAwesomeIcon icon={look.icon} className={cn("h-3.5 w-3.5", look.tone.fg)} />
    </span>
  );
}

export function HrmsHeader({ look }: { look: HrmsLook }) {
  return (
    <span className="mb-0.5 flex items-center gap-1.5">
      <span className={cn("text-[10px] font-semibold uppercase tracking-wide", look.tone.fg)}>HRMS · {look.section}</span>
      {look.badge && <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold", look.badge.className)}>{look.badge.label}</span>}
    </span>
  );
}

export function HrmsChips({ look }: { look: HrmsLook }) {
  if (!look.chips?.length) return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {look.chips.map((c) => (
        <span key={c.name} className="inline-flex items-baseline gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] text-emerald-900">
          <span className="font-semibold">{c.days.split(" ")[0]}</span>
          <span>{c.name}</span>
          {c.days.includes("(") && <span className="text-[10px] text-emerald-700/80">{c.days.slice(c.days.indexOf("("))}</span>}
        </span>
      ))}
    </span>
  );
}
