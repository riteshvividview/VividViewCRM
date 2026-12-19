import type { SupabaseClient, User } from "@supabase/supabase-js";
import { forgetProfile } from "@/lib/auth/fast";
import { setAccountActive, type Ceo } from "./access";

/**
 * Removing someone from User Management.
 *
 * Comments, assignments and tracked time belong to the login row in the database,
 * so deleting that row would delete their work too. Therefore:
 *  - somebody who never did anything is deleted completely;
 *  - somebody with work keeps only a name card (name, photo): their email, password,
 *    Google link, authenticator, teams and module access are gone and they can't sign in.
 * The HRMS record is never deleted here: it is unlinked and keeps their name and email.
 */

/** Marks a name card. `removed_email` lets the same person be added again with their old work. */
export interface RemovedFlags { removed_at?: string | null; removed_email?: string | null }
export const removedFlags = (u: Pick<User, "app_metadata"> | null | undefined): RemovedFlags => (u?.app_metadata ?? {}) as RemovedFlags;
export const isRemoved = (u: Pick<User, "app_metadata"> | null | undefined) => !!removedFlags(u).removed_at;

/** Everywhere a person leaves something behind that must keep their name. */
const WORK: [table: string, column: string][] = [
  ["task_assignees", "user_id"], ["task_assignees", "assigned_by"], ["task_comments", "author_id"], ["task_mentions", "mentioned_user_id"],
  ["task_time_entries", "user_id"], ["task_time_blocks", "user_id"], ["task_activity_log", "actor_id"], ["task_attachments", "uploaded_by"],
  ["task_project_messages", "author_id"], ["task_project_notes", "created_by"], ["task_project_notes", "updated_by"],
  ["task_projects", "created_by"], ["task_projects", "owner_id"], ["task_boards", "created_by"], ["task_boards", "owner_id"],
  ["task_sprints", "created_by"], ["task_labels", "created_by"], ["task_creator_changes", "from_user"], ["task_creator_changes", "to_user"], ["task_creator_changes", "changed_by"],
  ["tasks", "assignee_id"], ["tasks", "created_by"], ["tasks", "hold_by"], ["tasks", "deleted_by"],
  ["brand_assets", "uploaded_by"], ["brand_colors", "created_by"], ["announcements", "created_by"], ["bug_reports", "user_id"], ["bug_reports", "resolved_by"],
  ["calendar_events", "created_by"], ["documents", "owner_id"], ["workspaces", "owner_id"],
  ["hr_attendance_corrections", "requested_by"], ["hr_attendance_corrections", "reviewed_by"], ["hr_leave_replies", "author_id"],
  ["hr_leave_applications", "approved_by"], ["hr_leave_applications", "approver_l1_id"], ["hr_leave_applications", "approver_l2_id"], ["hr_leave_applications", "cancelled_by"],
  ["hr_comp_offs", "decided_by"], ["hr_expense_claims", "decided_by"], ["hr_loans", "decided_by"], ["hr_payroll_runs", "approved_by"],
  ["hr_employee_documents", "uploaded_by"], ["hr_announcements", "created_by"], ["hr_employees", "created_by"], ["hr_import_runs", "started_by"],
  ["leads", "created_by"], ["deals", "created_by"], ["invoices", "created_by"], ["campaigns", "created_by"], ["marketing_campaigns", "created_by"],
];

/** True when anything of theirs exists. A failed check counts as "yes", so work is never deleted by mistake. */
async function hasWork(db: SupabaseClient, userId: string): Promise<boolean> {
  const found = await Promise.all(WORK.map(async ([table, column]) => {
    const { data, error } = await db.from(table).select(column).eq(column, userId).limit(1);
    return !!error || (data?.length ?? 0) > 0;
  }));
  return found.some(Boolean);
}

/** Drops Google (and similar) sign-ins from an account. Returns an error message or null. */
export async function unlinkSocial(db: SupabaseClient, user: User): Promise<string | null> {
  if (!user.identities?.some((i) => i.provider !== "email")) return null;
  const { error } = await db.rpc("unlink_social_logins", { target: user.id });
  return error ? error.message : null;
}

/** Removes a person; their work and HRMS record stay. */
export async function removePerson(db: SupabaseClient, ceo: Ceo, user: User): Promise<{ error?: string; kept?: boolean }> {
  const id = user.id;
  const email = user.email ?? null;
  const { data: profile } = await db.from("profiles").select("full_name").eq("user_id", id).maybeSingle();
  const keep = await hasWork(db, id);

  if (keep) {
    const social = await unlinkSocial(db, user);
    if (social) return { error: `The Google sign-in could not be unlinked: ${social}` };
  }

  // Access goes first, so nothing can be done with the account while the rest runs.
  const off = await setAccountActive(db, id, false);
  if (off) return { error: off };

  // The HRMS record stays, standing on its own: name and email kept, login unlinked.
  const { data: emps, error: empError } = await db.from("hr_employees").select("id, full_name, work_email").eq("user_id", id).eq("workspace_id", ceo.workspaceId);
  if (empError) return { error: empError.message };
  for (const e of emps ?? []) {
    const { error } = await db.from("hr_employees")
      .update({ user_id: null, full_name: e.full_name || profile?.full_name || null, work_email: e.work_email || email }).eq("id", e.id);
    if (error) return { error: error.message };
  }

  if (!keep) {
    const { error } = await db.auth.admin.deleteUser(id);
    forgetProfile(id);
    return error ? { error: error.message } : { kept: false };
  }

  for (const f of user.factors ?? []) await db.auth.admin.mfa.deleteFactor({ userId: id, id: f.id });
  for (const [table, column] of [["team_members", "user_id"], ["task_project_members", "user_id"], ["task_watchers", "user_id"], ["profile_modules", "user_id"], ["user_devices", "user_id"], ["notifications", "user_id"]]) {
    const { error } = await db.from(table).delete().eq(column, id);
    if (error) return { error: error.message };
  }
  await db.from("teams").update({ manager_id: null }).eq("manager_id", id);

  // Last: the email is freed, the password is replaced by a random one and the account is marked.
  const { error } = await db.auth.admin.updateUserById(id, {
    email: `removed-${id}@removed.invalid`, email_confirm: true, password: `${crypto.randomUUID()}Aa1`,
    app_metadata: {
      ...user.app_metadata, removed_at: new Date().toISOString(), removed_email: email,
      invite_pending: false, must_change_password: false, backup_codes: null, backup_codes_at: null,
    },
  });
  forgetProfile(id);
  return error ? { error: error.message } : { kept: true };
}

/** The name card of someone removed earlier from this workspace who used this email. */
export async function findRemoved(db: SupabaseClient, ceo: Ceo, email: string): Promise<User | null> {
  for (let page = 1; page <= 20; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    for (const u of data?.users ?? []) {
      if (!isRemoved(u) || removedFlags(u).removed_email?.toLowerCase() !== email) continue;
      const { data: p } = await db.from("profiles").select("workspace_id").eq("user_id", u.id).maybeSingle();
      if (p?.workspace_id === ceo.workspaceId) return u;
    }
    if ((data?.users.length ?? 0) < 1000) break;
  }
  return null;
}
