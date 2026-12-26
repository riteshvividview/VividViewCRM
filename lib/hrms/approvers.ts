import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Who may approve leave besides the CEOs (super admins), set by a super admin in HRMS settings.
 * Stored as { "<department id>": [employee ids], "all": [employee ids] }.
 * "all" covers every department. The applicant never sees this list.
 */
export type ApproverMap = Record<string, string[]>;
export const ALL = "all";

export async function readApprovers(admin: SupabaseClient, workspaceId: string): Promise<ApproverMap> {
  const { data, error } = await admin.from("hr_settings").select("leave_approvers").eq("workspace_id", workspaceId).maybeSingle();
  if (error || !data?.leave_approvers || typeof data.leave_approvers !== "object") return {}; // before RUN-ME-80: CEOs only
  return data.leave_approvers as ApproverMap;
}

/** Employee ids that may decide leave for someone in this department. */
export function approversFor(map: ApproverMap, departmentId: string | null | undefined): string[] {
  return [...new Set([...(map[ALL] ?? []), ...(departmentId ? map[departmentId] ?? [] : [])])];
}

/** Departments this employee approves for; `all` when they cover everyone. */
export function scopeOf(map: ApproverMap, employeeId: string | null): { all: boolean; departments: string[] } {
  if (!employeeId) return { all: false, departments: [] };
  return {
    all: (map[ALL] ?? []).includes(employeeId),
    departments: Object.entries(map).filter(([k, ids]) => k !== ALL && ids.includes(employeeId)).map(([k]) => k),
  };
}
