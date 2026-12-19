/**
 * Optional parts of HRMS a super admin can switch on or off (HRMS > Settings).
 * Off means: no menu entry, the page shows a notice, and its API refuses. Nothing is deleted.
 * To make another part optional, add one entry here.
 */
export interface HrmsFeature {
  key: string;
  label: string;
  description: string;
  /** Page it controls. */
  href: string;
  /** Records API resource it controls (app/api/hrms/records/_config.ts). */
  resource: string;
  /** Used until a super admin chooses. */
  defaultOn: boolean;
}

export const HRMS_FEATURES: HrmsFeature[] = [
  {
    key: "loans", label: "Loans & Advances", href: "/dashboard/hrms/loans", resource: "loans", defaultOn: false,
    description: "Employees ask for a loan or salary advance; payroll recovers it month by month",
  },
  {
    key: "comp_off", label: "Comp-off", href: "/dashboard/hrms/comp-off", resource: "comp-offs", defaultOn: false,
    description: "Employees who worked on a day off ask for a day off in return",
  },
  {
    key: "helpdesk", label: "Helpdesk tickets", href: "/dashboard/hrms/helpdesk", resource: "tickets", defaultOn: false,
    description: "Employees raise questions or problems and HR answers them",
  },
];

/** How a switched-on part appears in the signed-in person's feature list. */
export const hrmsFeatureKey = (key: string) => `hrms_${key}`;

/** The optional part a page belongs to, if any. */
export const hrmsFeatureForPath = (path: string) =>
  HRMS_FEATURES.find((f) => path === f.href || path.startsWith(f.href + "/")) ?? null;
