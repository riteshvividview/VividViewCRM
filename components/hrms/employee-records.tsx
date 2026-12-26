"use client";

import { lazy, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAllowedModuleIds, useShellProfile } from "@/lib/supabase/profile-context";
import { canAccessRoute } from "@/lib/rbac/modules";
import { hrmsFeatureForPath, hrmsFeatureKey } from "@/lib/hrms/features";
import { EmployeeScope, profileLink } from "./employee-scope";

const checklists = lazy(() => import("@/app/dashboard/hrms/onboarding/page"));
const views = [
  { key: "assets", label: "Assets", View: lazy(() => import("@/app/dashboard/hrms/assets/page")) },
  { key: "expenses", label: "Expenses", View: lazy(() => import("@/app/dashboard/hrms/expenses/page")) },
  { key: "loans", label: "Loans", View: lazy(() => import("@/app/dashboard/hrms/loans/page")) },
  { key: "tax", label: "Tax", View: lazy(() => import("@/app/dashboard/hrms/tax/page")) },
  { key: "wfh", label: "Work from home", View: lazy(() => import("@/app/dashboard/hrms/wfh/page")) },
  { key: "comp-off", label: "Comp-off", View: lazy(() => import("@/app/dashboard/hrms/comp-off/page")) },
  { key: "goals", label: "Goals", View: lazy(() => import("@/app/dashboard/hrms/goals/page")) },
  { key: "reviews", label: "Reviews", View: lazy(() => import("@/app/dashboard/hrms/reviews/page")) },
  { key: "onboarding", label: "Onboarding", View: checklists },
  { key: "offboarding", label: "Offboarding", View: checklists },
  { key: "helpdesk", label: "Helpdesk", View: lazy(() => import("@/app/dashboard/hrms/helpdesk/page")) },
];

export function EmployeeRecords({
  id,
  name,
  refreshBalances,
}: {
  id: string;
  name: string;
  refreshBalances: () => void;
}) {
  const section = useSearchParams().get("section");
  const profile = useShellProfile();
  const modules = new Set(useAllowedModuleIds());
  const available = views.filter((v) => {
    const path = "/dashboard/hrms/" + (v.key === "offboarding" ? "onboarding" : v.key);
    const feature = hrmsFeatureForPath(path);
    return canAccessRoute(modules, path) && (!feature || profile?.features?.includes(hrmsFeatureKey(feature.key)));
  });
  const current = section ? available.find((v) => v.key === section) : available[0];
  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5 space-y-5 min-w-0">
      <label className="block sm:hidden text-sm font-medium">
        Record type
        <select
          className="mt-2 h-10 rounded-md border bg-background w-full px-3"
          value={current?.key ?? ""}
          onChange={(e) => window.history.pushState(null, "", profileLink(id, e.target.value))}
        >
          {!current && (
            <option value="" disabled>
              Choose records
            </option>
          )}
          {available.map((v) => (
            <option key={v.key} value={v.key}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <nav aria-label="Employee records" className="hidden sm:flex gap-1.5 flex-wrap border-b pb-4">
        {available.map((v) => (
          <a
            key={v.key}
            aria-current={current === v ? "page" : undefined}
            className={
              "inline-flex items-center rounded-md px-3 py-2 text-sm font-medium " +
              (current === v ? "bg-purple-700 text-white" : "bg-muted hover:bg-purple-100 hover:text-purple-900")
            }
            href={profileLink(id, v.key)}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              window.history.pushState(null, "", event.currentTarget.href);
            }}
          >
            {v.label}
          </a>
        ))}
      </nav>
      {current ? (
        <EmployeeScope.Provider key={id + current.key} value={{ id, name, section: current.key, refreshBalances }}>
          <Suspense fallback={<p role="status">Loading records…</p>}>
            <current.View />
          </Suspense>
        </EmployeeScope.Provider>
      ) : (
        <p>This section is unavailable. Choose another record type.</p>
      )}
    </div>
  );
}
