import type { UserRole } from "@/types";

// ── Types ─────────────────────────────────────────────────────────────────────

export type ModuleId =
  | "crm_leads" | "crm_deals" | "crm_contacts" | "crm_companies"
  | "crm_mailing" | "crm_campaigns"
  | "mgmt_calendar" | "mgmt_teams" | "mgmt_products" | "mgmt_documents"
  | "hrms_core" | "hrms_attendance" | "hrms_leaves" | "hrms_payroll"
  | "hrms_self_service" | "hrms_performance" | "hrms_hiring"
  | "invoices" | "tasks" | "analytics" | "admin_users";

export interface ModuleNavItem {
  id: string;
  href: string;
  icon: string;
  label: string;
  roleLabels?: Partial<Record<UserRole, string>>;
  /** Show this item only to these roles (default: everyone with the module). */
  roles?: UserRole[];
}

/** HRMS is open to these accounts before release, so the developer can see the staff view. Remove when HRMS opens to everyone. */
export const HRMS_PREVIEW_USERS = ["28933a85-eb55-422b-80d8-305a058a8c1e"];

export type AppId = "hrms" | "tasks" | "crm" | "finance" | "admin";

export interface AppDef {
  id: AppId;
  label: string;
  description: string;
  icon: string;
  accent: string; // tailwind gradient classes
  /** Not released yet: shown on the launcher as "Coming soon" and cannot be opened. */
  comingSoon?: boolean;
  /** While comingSoon is set: the roles that can already open it. Everyone else still sees "Coming soon". */
  openTo?: UserRole[];
  /** Single people who may open the app before it is released (for testing). */
  openToUsers?: string[];
  /** Switched off for everyone: not listed anywhere and its pages cannot be opened. Remove the flag to bring the app back. */
  hidden?: boolean;
}

// Top-level apps shown on the launcher. Each module belongs to exactly one app,
// and the sidebar only shows the modules of the app the user is currently in.
export const APPS: AppDef[] = [
  { id: "hrms",    label: "HRMS",            description: "Employees, attendance, leave, payroll, performance & hiring", icon: "Users",       accent: "from-purple-600 to-violet-700", comingSoon: true, openTo: ["super_admin"], openToUsers: HRMS_PREVIEW_USERS },
  { id: "tasks",   label: "Task Management", description: "Brands, boards, files, chat and team planning",               icon: "CircleCheck", accent: "from-blue-600 to-indigo-700" },
  { id: "crm",     label: "CRM",             description: "Leads, deals, contacts, campaigns and sales teams",            icon: "Handshake",   accent: "from-emerald-600 to-teal-700", hidden: true },
  { id: "finance", label: "Invoices",        description: "Invoices, payments and billing settings",                      icon: "Receipt",     accent: "from-amber-500 to-orange-600", hidden: true },
  { id: "admin",   label: "User Management", description: "Add people, set their roles and control what they can open",   icon: "ShieldCheck", accent: "from-slate-600 to-slate-800" },
];

export interface Module {
  id: ModuleId;
  app: AppId;
  label: string;         // shown in module manager UI
  group: string;         // grouping in module manager
  routePrefixes: string[]; // all URL prefixes this module protects
  exactRoutes?: string[];  // paths granted exactly (not their sub-paths), e.g. an app's home page
  defaultRoles: UserRole[];
  /** Switched off for everyone while the rest of its app stays available. */
  hidden?: boolean;
  nav: {
    groupId: string;
    groupLabel: string;
    items: ModuleNavItem[];
  };
}

export interface ModuleOverride {
  module_id: string;
  granted: boolean;
}

// ── Module Registry ───────────────────────────────────────────────────────────
// To add a new module: add ONE entry to this array. Everything else is automatic.
// Route protection, nav generation, and module manager all derive from this list.

export const MODULES: Module[] = [
  // ── CRM ───────────────────────────────────────────────────────────────────
  {
    id: "crm_leads", label: "Leads", group: "CRM", app: "crm",
    routePrefixes: ["/dashboard/leads"],
    defaultRoles: ["super_admin", "team_lead"],
    nav: { groupId: "sales", groupLabel: "Sales", items: [
      { id: "leads", href: "/dashboard/leads", icon: "UserRoundSearch", label: "Leads" },
    ]},
  },
  {
    id: "crm_deals", label: "Deals", group: "CRM", app: "crm",
    routePrefixes: ["/dashboard/deals"],
    defaultRoles: ["super_admin", "team_lead"],
    nav: { groupId: "sales", groupLabel: "Sales", items: [
      { id: "deals", href: "/dashboard/deals", icon: "Handshake", label: "Deals" },
    ]},
  },
  {
    id: "crm_contacts", label: "Contacts", group: "CRM", app: "crm",
    routePrefixes: ["/dashboard/contacts"],
    defaultRoles: ["super_admin", "team_lead"],
    nav: { groupId: "sales", groupLabel: "Sales", items: [
      { id: "contacts", href: "/dashboard/contacts", icon: "Users", label: "Contacts" },
    ]},
  },
  {
    id: "crm_companies", label: "Companies", group: "CRM", app: "crm",
    routePrefixes: ["/dashboard/companies"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "sales", groupLabel: "Sales", items: [
      { id: "companies", href: "/dashboard/companies", icon: "Building2", label: "Companies" },
    ]},
  },
  {
    id: "crm_mailing", label: "Bulk Mailing", group: "CRM", app: "crm",
    routePrefixes: ["/dashboard/mailing"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "communication", groupLabel: "Communication", items: [
      { id: "mailing", href: "/dashboard/mailing", icon: "Mail", label: "Bulk Mailing" },
    ]},
  },
  {
    id: "crm_campaigns", label: "Marketing Campaigns", group: "CRM", app: "crm",
    routePrefixes: ["/dashboard/campaigns"],
    defaultRoles: ["super_admin", "team_lead"],
    nav: { groupId: "communication", groupLabel: "Communication", items: [
      { id: "campaigns", href: "/dashboard/campaigns", icon: "Megaphone", label: "Marketing Campaigns" },
    ]},
  },

  // ── Management ────────────────────────────────────────────────────────────
  {
    id: "mgmt_calendar", label: "Sales Calendar", group: "Management", app: "crm",
    routePrefixes: ["/dashboard/calendar"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "management", groupLabel: "Management", items: [
      { id: "calendar", href: "/dashboard/calendar", icon: "CalendarDays", label: "Sales Calendar" },
    ]},
  },
  {
    id: "mgmt_teams", label: "Teams & Targets", group: "Management", app: "crm",
    routePrefixes: ["/dashboard/teams"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "management", groupLabel: "Management", items: [
      { id: "teams", href: "/dashboard/teams", icon: "Target", label: "Teams & Targets" },
    ]},
  },
  {
    id: "mgmt_products", label: "Products", group: "Management", app: "crm",
    routePrefixes: ["/dashboard/products"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "management", groupLabel: "Management", items: [
      { id: "products", href: "/dashboard/products", icon: "Package", label: "Products" },
    ]},
  },
  {
    id: "mgmt_documents", label: "Documents", group: "Management", app: "crm",
    routePrefixes: ["/dashboard/documents"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "management", groupLabel: "Management", items: [
      { id: "documents", href: "/dashboard/documents", icon: "FileText", label: "Documents" },
    ]},
  },

  // ── HRMS ──────────────────────────────────────────────────────────────────
  // hrms_core covers /dashboard/hrms/* broadly (HR Dashboard, Employees, Departments).
  // Sub-modules below grant specific sub-paths to roles that don't have hrms_core.
  // Example: employees get hrms_attendance but NOT hrms_core, so they can't see /dashboard/hrms.
  {
    id: "hrms_self_service", app: "hrms", label: "Employee Self-Service", group: "HRMS",
    exactRoutes: ["/dashboard/hrms"],
    routePrefixes: [
      "/dashboard/hrms/me", "/dashboard/hrms/comp-off", "/dashboard/hrms/wfh", "/dashboard/hrms/tax",
      "/dashboard/hrms/org-chart", "/dashboard/hrms/announcements", "/dashboard/hrms/expenses",
      "/dashboard/hrms/loans", "/dashboard/hrms/helpdesk", "/dashboard/hrms/payslips", "/dashboard/hrms/exits",
    ],
    defaultRoles: ["super_admin", "hr", "team_lead", "employee"],
    nav: { groupId: "hrms_engage", groupLabel: "Me & Requests", items: [
      { id: "hrms-home",     href: "/dashboard/hrms",               icon: "Home",       label: "Home" },
      { id: "hrms-me",       href: "/dashboard/hrms/me",            icon: "UserRound",  label: "My HR Profile", roles: ["hr", "team_lead", "employee"] },
      { id: "announcements", href: "/dashboard/hrms/announcements", icon: "Megaphone",  label: "Announcements" },
      { id: "org-chart",     href: "/dashboard/hrms/org-chart",     icon: "Network",    label: "Org Chart" },
      { id: "expenses",      href: "/dashboard/hrms/expenses",      icon: "Receipt",    label: "Expenses",
        roleLabels: { employee: "My Expenses", team_lead: "My Expenses" } },
      { id: "comp-off",      href: "/dashboard/hrms/comp-off",      icon: "CalendarOff", label: "Comp-off" },
      { id: "tax",           href: "/dashboard/hrms/tax",           icon: "FileText",   label: "Tax & Investments" },
      { id: "loans",         href: "/dashboard/hrms/loans",         icon: "HandCoins",  label: "Loans & Advances" },
      { id: "helpdesk",      href: "/dashboard/hrms/helpdesk",      icon: "LifeBuoy",   label: "Helpdesk" },
      { id: "exits",         href: "/dashboard/hrms/exits",         icon: "LogOut",     label: "Exits & F&F",
        roleLabels: { employee: "Resignation", team_lead: "Resignation" } },
    ]},
  },
  {
    id: "hrms_attendance", label: "Attendance", group: "HRMS", app: "hrms",
    routePrefixes: ["/dashboard/hrms/attendance"],
    defaultRoles: ["super_admin", "hr", "team_lead", "employee"],
    nav: { groupId: "hrms_time", groupLabel: "Time & Pay", items: [
      { id: "attendance", href: "/dashboard/hrms/attendance", icon: "Clock", label: "Attendance",
        roleLabels: { employee: "My Attendance", team_lead: "Team Attendance" } },
      { id: "location-checks", href: "/dashboard/hrms/attendance/location-checks", icon: "MapPin", label: "Location checks", roles: ["super_admin", "hr"] },
    ]},
  },
  {
    id: "hrms_leaves", label: "Leave Management", group: "HRMS", app: "hrms",
    routePrefixes: ["/dashboard/hrms/leaves"],
    defaultRoles: ["super_admin", "hr", "team_lead", "employee"],
    nav: { groupId: "hrms_time", groupLabel: "Time & Pay", items: [
      { id: "leaves", href: "/dashboard/hrms/leaves", icon: "CalendarOff", label: "Leaves",
        roleLabels: { employee: "My Leaves", team_lead: "Team Leaves" } },
    ]},
  },
  {
    id: "hrms_payroll", label: "Payroll", group: "HRMS", app: "hrms",
    routePrefixes: ["/dashboard/hrms/payroll"],
    defaultRoles: ["super_admin", "hr", "team_lead", "employee"],
    nav: { groupId: "hrms_time", groupLabel: "Time & Pay", items: [
      { id: "payroll", href: "/dashboard/hrms/payroll", icon: "Banknote", label: "Payroll",
        roleLabels: { employee: "My Payslips", team_lead: "My Payslips" } },
    ]},
  },
  {
    id: "hrms_performance", app: "hrms", label: "Performance", group: "HRMS",
    routePrefixes: ["/dashboard/hrms/goals", "/dashboard/hrms/reviews", "/dashboard/hrms/praise"],
    defaultRoles: ["super_admin", "hr", "team_lead", "employee"],
    nav: { groupId: "hrms_performance", groupLabel: "Performance", items: [
      { id: "goals",   href: "/dashboard/hrms/goals",   icon: "Target", label: "Goals & OKRs" },
      { id: "reviews", href: "/dashboard/hrms/reviews", icon: "Star",   label: "Reviews" },
      { id: "praise",  href: "/dashboard/hrms/praise",  icon: "Award",  label: "Praise & Feedback" },
    ]},
  },
  {
    id: "hrms_core", label: "HRMS (Full Access)", group: "HRMS", app: "hrms",
    routePrefixes: ["/dashboard/hrms"],
    defaultRoles: ["super_admin", "hr"],
    nav: { groupId: "hrms", groupLabel: "Core HR", items: [
      { id: "employees",   href: "/dashboard/hrms/employees",   icon: "UserRound",       label: "Employees" },
      { id: "departments", href: "/dashboard/hrms/departments", icon: "Building2",       label: "Departments" },
      { id: "assets",      href: "/dashboard/hrms/assets",      icon: "Laptop",          label: "Assets" },
      { id: "hrms-settings", href: "/dashboard/hrms/settings",  icon: "Settings",        label: "Settings", roles: ["super_admin"] },
      // Shown only when the developer switches on "Questions for the CEO" for this person.
      { id: "ceo-questions", href: "/dashboard/hrms/questions", icon: "MessageSquare",   label: "Questions", roles: ["super_admin"] },
    ]},
  },
  {
    id: "hrms_hiring", app: "hrms", label: "Hiring & Onboarding", group: "HRMS",
    routePrefixes: ["/dashboard/hrms/recruitment", "/dashboard/hrms/onboarding"],
    defaultRoles: ["super_admin", "hr"],
    nav: { groupId: "hrms_hiring", groupLabel: "Hiring", items: [
      { id: "recruitment", href: "/dashboard/hrms/recruitment", icon: "Briefcase",      label: "Recruitment" },
      { id: "onboarding",  href: "/dashboard/hrms/onboarding",  icon: "ClipboardCheck", label: "On/Offboarding" },
    ]},
  },

  // ── Finance ───────────────────────────────────────────────────────────────
  {
    id: "invoices", label: "Invoices", group: "Finance", app: "finance",
    routePrefixes: ["/dashboard/invoices"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "invoices", groupLabel: "Invoices", items: [
      { id: "invoices",         href: "/dashboard/invoices",          icon: "Receipt",   label: "All Invoices" },
      { id: "new-invoice",      href: "/dashboard/invoices/new",      icon: "FilePlus",  label: "New Invoice" },
      { id: "invoice-settings", href: "/dashboard/invoices/settings", icon: "Settings2", label: "Invoice Settings" },
    ]},
  },

  // ── Productivity ──────────────────────────────────────────────────────────
  {
    id: "tasks", label: "Task Manager", group: "Productivity", app: "tasks",
    routePrefixes: ["/dashboard/actions"],
    defaultRoles: ["super_admin", "hr", "team_lead", "employee"],
    nav: { groupId: "tasks", groupLabel: "Tasks", items: [
      { id: "actions",        href: "/dashboard/actions",          icon: "CalendarDays",  label: "My work",  roles: ["hr", "team_lead", "employee"] },
      { id: "task-schedule",  href: "/dashboard/actions/calendar", icon: "Clock",         label: "Schedule", roles: ["hr", "team_lead", "employee"] },
      { id: "task-all",       href: "/dashboard/actions/tasks",    icon: "CircleCheck",   label: "Tasks" },
      { id: "actions-ceo",    href: "/dashboard/actions",          icon: "CalendarDays",  label: "Planner",  roles: ["super_admin"] },
      { id: "task-team",      href: "/dashboard/actions/teams",    icon: "Users",         label: "Team" },
      { id: "task-projects",  href: "/dashboard/actions/brands",   icon: "Tag",           label: "Brands" },
      { id: "task-storage",   href: "/dashboard/actions/storage",  icon: "HardDrive",     label: "Storage",  roles: ["super_admin"] },
      { id: "task-on-hold",   href: "/dashboard/actions/on-hold",  icon: "PauseCircle",   label: "Tasks on hold" },
      { id: "task-reports",   href: "/dashboard/actions/reports",  icon: "BarChart3",     label: "Reports",  roles: ["super_admin"] },
      { id: "task-trash",     href: "/dashboard/actions/trash",    icon: "Trash2",        label: "Trash",    roles: ["super_admin"] },
      { id: "task-settings",  href: "/dashboard/actions/settings", icon: "Settings",      label: "Settings", roles: ["super_admin"] },
    ]},
  },

  // ── Analytics ─────────────────────────────────────────────────────────────
  {
    id: "analytics", label: "Analytics & Reports", group: "Analytics", app: "admin", hidden: true,
    routePrefixes: ["/dashboard/reports", "/dashboard/integrations", "/dashboard/email-settings"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "analytics", groupLabel: "Analytics & Setup", items: [
      { id: "reports",        href: "/dashboard/reports",        icon: "BarChart3", label: "Reports" },
      { id: "integrations",   href: "/dashboard/integrations",   icon: "Puzzle",    label: "Integrations" },
      { id: "email-settings", href: "/dashboard/email-settings", icon: "Settings2", label: "Email Settings" },
      { id: "settings",       href: "/dashboard/settings",       icon: "Settings",  label: "Settings" },
    ]},
  },

  // ── Administration ────────────────────────────────────────────────────────
  {
    id: "admin_users", label: "User Management", group: "Administration", app: "admin",
    routePrefixes: ["/dashboard/users"],
    defaultRoles: ["super_admin"],
    nav: { groupId: "admin", groupLabel: "Administration", items: [
      { id: "users", href: "/dashboard/users", icon: "ShieldCheck", label: "User Management" },
    ]},
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/** A module is off when it, or the whole app it belongs to, is switched off. */
export function isModuleOff(m: Module): boolean {
  return !!m.hidden || !!APPS.find((a) => a.id === m.app)?.hidden;
}

// Routes always accessible regardless of module grants
// "/dashboard" itself (the app launcher) is matched exactly, not as a prefix.
export const UNIVERSAL_DASHBOARD_ROUTES = [
  "/dashboard/profile",
  "/dashboard/settings",
  "/dashboard/access-denied",
];

export function getEffectiveModules(
  role: UserRole,
  overrides: ModuleOverride[]
): Set<ModuleId> {
  const effective = new Set<ModuleId>(
    MODULES.filter((m) => m.defaultRoles.includes(role)).map((m) => m.id)
  );

  for (const override of overrides) {
    const id = override.module_id as ModuleId;
    if (override.granted) {
      effective.add(id);
    } else {
      effective.delete(id);
    }
  }

  return effective;
}

export function canAccessRoute(
  allowedModules: Set<ModuleId>,
  pathname: string
): boolean {
  if (pathname === "/dashboard") return true;
  if (UNIVERSAL_DASHBOARD_ROUTES.some(
    (r) => pathname === r || pathname.startsWith(r + "/")
  )) return true;

  // Pages of switched-off apps cannot be opened by anyone, whatever their role.
  return MODULES
    .filter((m) => allowedModules.has(m.id) && !isModuleOff(m))
    .some((m) =>
      (m.exactRoutes ?? []).includes(pathname) ||
      m.routePrefixes.some(
        (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
      )
    );
}

// Which app a pathname belongs to (longest matching module prefix wins).
export function getAppForPath(pathname: string): AppId | null {
  let best: { app: AppId; len: number } | null = null;
  for (const m of MODULES) {
    for (const prefix of m.routePrefixes) {
      if ((pathname === prefix || pathname.startsWith(prefix + "/")) && (!best || prefix.length > best.len)) {
        best = { app: m.app, len: prefix.length };
      }
    }
  }
  return best?.app ?? null;
}

/** Apps the user can open (released apps, and unreleased ones already open to their role). */
export function getAllowedApps(allowedModules: Set<ModuleId>, role: UserRole, userId?: string | null): AppDef[] {
  return APPS.filter((a) => !isComingSoonApp(a.id, role, userId) && MODULES.some((m) => m.app === a.id && allowedModules.has(m.id) && !isModuleOff(m)));
}

/** Apps the user will get, but that are not released yet. */
export function getComingSoonApps(allowedModules: Set<ModuleId>, role: UserRole, userId?: string | null): AppDef[] {
  return APPS.filter((a) => isComingSoonApp(a.id, role, userId) && MODULES.some((m) => m.app === a.id && allowedModules.has(m.id) && !isModuleOff(m)));
}

export function isHiddenApp(appId: AppId | null): boolean {
  return !!appId && !!APPS.find((a) => a.id === appId)?.hidden;
}

/** Not released for this role yet. */
export function isComingSoonApp(appId: AppId | null, role: UserRole, userId?: string | null): boolean {
  const app = APPS.find((a) => a.id === appId);
  return !!app?.comingSoon && !app.openTo?.includes(role) && !(userId && app.openToUsers?.includes(userId));
}

// First menu item of an app that this role sees — the app's entry point.
export function getAppHome(appId: AppId, allowedModules: Set<ModuleId>, role: UserRole): string | null {
  const mod = MODULES.find((m) => m.app === appId && allowedModules.has(m.id) && !isModuleOff(m));
  return mod?.nav.items.find((i) => !i.roles || i.roles.includes(role))?.href ?? null;
}
