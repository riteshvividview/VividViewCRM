import type { SupabaseClient } from "@supabase/supabase-js";
import { isHR, type AuthContext } from "./helpers";

/** HR and the CEO see anyone; a team lead sees their direct reports; everyone sees themselves. */
export async function canSeeEmployee(db: SupabaseClient, ctx: AuthContext, employeeId: string) {
  const { data } = await db.from("hr_employees").select("id, full_name, employee_code, designation, time_type, department_id, date_of_joining, date_of_exit, reporting_manager_id, profiles(full_name, avatar_url)")
    .eq("id", employeeId).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!data) return null;
  if (isHR(ctx.role) || data.id === ctx.employeeId) return data;
  if (ctx.role === "team_lead" && ctx.employeeId && data.reporting_manager_id === ctx.employeeId) return data;
  return null;
}
