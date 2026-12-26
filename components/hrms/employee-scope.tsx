"use client";

import { createContext, useContext } from "react";

export const EmployeeScope = createContext<{
  id: string;
  name: string;
  section: string;
  refreshBalances: () => void;
} | null>(null);
export const useEmployeeScope = () => useContext(EmployeeScope);

const sections: Record<string, string> = {
  assets: "assets",
  expenses: "expenses",
  loans: "loans",
  goals: "goals",
  reviews: "reviews",
  "wfh-requests": "wfh",
  "comp-offs": "comp-off",
  "tax-declarations": "tax",
  tickets: "helpdesk",
  checklists: "onboarding",
  exits: "exit",
};

export function profileLink(id: string, section: string) {
  const tab = sections[section] || section;
  const params = new URLSearchParams(
    ["overview", "attendance", "leaves", "payroll", "policy", "history", "exit", "background", "documents"].includes(tab)
      ? { tab }
      : { tab: "records", section: tab },
  );
  return "/dashboard/hrms/employees/" + encodeURIComponent(id) + "?" + params;
}

export function EmployeeName({
  id,
  resource,
  children,
}: {
  id: string;
  resource: string;
  children: React.ReactNode;
}) {
  if (!sections[resource] && resource !== "offboarding") return <>{children}</>;
  return (
    <a
      className="font-medium text-purple-700 hover:underline dark:text-purple-300"
      href={profileLink(id, resource)}
    >
      {children}
    </a>
  );
}
