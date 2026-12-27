import type { UserRole } from "@/types";
import { hrmsFeatureForPath, hrmsFeatureKey } from "@/lib/hrms/features";
import { MODULES, getAllowedApps, getAppHome, isComingSoonApp, isModuleOff, type AppId, type ModuleId } from "@/lib/rbac/modules";

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

export type NavItem = {
  id: string;
  label: string;
  href: string;
  icon: string;
  badge?: number;
};

/** HRMS menu: what is used every day first, set-up last. Anything not listed here lands in "More". */
const HRMS_MENU: { id: string; label: string; items: string[] }[] = [
  { id: "hr_daily",    label: "Daily",       items: ["hrms-home", "ceo-questions", "leaves", "attendance", "employees", "payroll"] },
  { id: "hr_requests", label: "Requests",    items: ["expenses", "comp-off", "loans", "helpdesk", "exits"] },
  { id: "hr_mine",     label: "My details",  items: ["hrms-me", "tax"] },
  { id: "hr_company",  label: "Company",     items: ["announcements", "org-chart", "departments", "assets"] },
  { id: "hr_perf",     label: "Performance", items: ["goals", "reviews", "praise"] },
  { id: "hr_hiring",   label: "Hiring",      items: ["recruitment", "onboarding"] },
  { id: "hr_setup",    label: "Setup",       items: ["hrms-settings"] },
];

function arrangeHrms(groups: Map<string, NavGroup>, features: string[]) {
  const items = [...groups.values()].flatMap((g) => g.items).filter((i) => {
    const f = hrmsFeatureForPath(i.href);
    if (i.id === "ceo-questions") return features.includes("ceo_questions"); // a developer-console switch
    return !f || features.includes(hrmsFeatureKey(f.key)); // switched-off parts have no menu entry
  });
  groups.clear();
  for (const g of HRMS_MENU) groups.set(g.id, { id: g.id, label: g.label, items: g.items.flatMap((id) => items.find((i) => i.id === id) ?? []) });
  const placed = new Set(HRMS_MENU.flatMap((g) => g.items));
  groups.set("hr_more", { id: "hr_more", label: "More", items: items.filter((i) => !placed.has(i.id)) });
}

// Build nav dynamically from the module registry filtered by the user's effective modules.
// Role-specific labels (e.g. "My Attendance" for employee) are applied here.
// Pass `app` to restrict the nav to a single app (the sidebar does this); omit it for all apps.
// When `app` is null (launcher, profile) the nav lists the apps themselves.
export function getNavGroups(allowedModules: Set<ModuleId>, role: UserRole, app?: AppId | null, features: string[] = [], userId?: string | null): NavGroup[] {
  const groupMap = new Map<string, NavGroup>();

  if (app === null) {
    groupMap.set("apps", {
      id: "apps",
      label: "Apps",
      items: [
        { id: "launcher", href: "/dashboard", icon: "LayoutGrid", label: "All Apps" },
        ...getAllowedApps(allowedModules, role, userId).map((a) => ({
          id: "app-" + a.id, href: getAppHome(a.id, allowedModules, role) ?? "/dashboard", icon: a.icon, label: a.label,
        })),
      ],
    });
  }

  for (const mod of MODULES) {
    if (app !== undefined && mod.app !== app) continue;
    if (!allowedModules.has(mod.id)) continue;
    if (isComingSoonApp(mod.app, role, userId) || isModuleOff(mod)) continue; // unreleased / switched-off apps have no menu

    let group = groupMap.get(mod.nav.groupId);
    if (!group) {
      group = { id: mod.nav.groupId, label: mod.nav.groupLabel, items: [] };
      groupMap.set(mod.nav.groupId, group);
    }

    for (const item of mod.nav.items) {
      if (group.items.some((i) => i.id === item.id)) continue; // dedup
      if (item.roles && !item.roles.includes(role)) continue;
      const label = item.roleLabels?.[role] ?? item.label;
      group.items.push({ id: item.id, href: item.href, icon: item.icon, label });
    }
  }

  if (app === "hrms") arrangeHrms(groupMap, features);

  // Account link always shown last
  groupMap.set("account", {
    id: "account",
    label: "Account",
    items: [{ id: "profile", href: "/dashboard/settings", icon: "UserRound", label: "Profile settings" }],
  });

  return Array.from(groupMap.values()).filter((g) => g.items.length > 0);
}
