import { SupabaseClient } from "@supabase/supabase-js";
import type { NotificationType } from "@/modules/notifications/types";
import { notifyUsers as send } from "@/app/api/tasks/_lib/notify";
import { isComingSoonApp } from "@/lib/rbac/modules";
import type { UserRole } from "@/types";

export interface NotifyParams {
  type: NotificationType;
  title: string;
  body: string;
  entity_type?: string;
  entity_id?: string;
}

/**
 * Notifies people about something in HRMS: saved to their bell and pushed live.
 * Left out: switched-off accounts, people whose role can't open HRMS yet (the link
 * would lead nowhere), and anyone in `except` (usually whoever did the action).
 */
export async function notifyUsers(
  admin: SupabaseClient,
  workspaceId: string,
  userIds: (string | null | undefined)[],
  params: NotifyParams,
  except: (string | null | undefined)[] = [],
) {
  const ids = [...new Set(userIds.filter((id): id is string => !!id && !except.includes(id)))];
  if (!ids.length) return;
  const { data } = await admin.from("profiles").select("user_id, role, disabled").eq("workspace_id", workspaceId).in("user_id", ids);
  const reachable = (data ?? []).filter((p) => !p.disabled && !isComingSoonApp("hrms", (p.role ?? "employee") as UserRole, p.user_id as string));
  await send(admin, workspaceId, reachable.map((p) => p.user_id as string), params);
}

/** Notifies every super admin and HR person in the workspace. */
export async function notifyHR(admin: SupabaseClient, workspaceId: string, params: NotifyParams, except: (string | null | undefined)[] = []) {
  const { data } = await admin.from("profiles").select("user_id").eq("workspace_id", workspaceId).in("role", ["super_admin", "hr"]);
  await notifyUsers(admin, workspaceId, (data ?? []).map((p) => p.user_id as string), params, except);
}

/** Display name of an employee record. */
export async function employeeName(admin: SupabaseClient, employeeId: string | null | undefined): Promise<string> {
  if (!employeeId) return "An employee";
  const { data } = await admin.from("hr_employees").select("employee_code, full_name, profiles(full_name)").eq("id", employeeId).maybeSingle();
  const p = data?.profiles as unknown as { full_name?: string } | { full_name?: string }[] | null | undefined;
  return (Array.isArray(p) ? p[0] : p)?.full_name ?? data?.employee_code ?? "An employee";
}

/** "14 Dec" or "14 Dec to 16 Dec", for notification texts. */
export const daysText = (n: number) => (n === 0.5 ? "Half a day" : `${n} ${n === 1 ? "day" : "days"}`);

export function dayRange(from: string, to?: string | null): string {
  const f = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return !to || to === from ? f(from) : `${f(from)} to ${f(to)}`;
}
