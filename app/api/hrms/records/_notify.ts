import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthContext } from "../attendance/_lib/helpers";
import { dayRange, employeeName, notifyHR, notifyUsers } from "../attendance/_lib/notifications";

type Row = Record<string, unknown>;
const inr = (v: unknown) => `Rs ${Number(v ?? 0).toLocaleString("en-IN")}`;
const say = (v: unknown) => String(v ?? "").replace(/_/g, " ");

/** What HR is told when an employee sends something in. */
const REQUESTS: Record<string, { title: string; text: (r: Row) => string }> = {
  expenses: { title: "New expense claim", text: (r) => `claimed ${inr(r.amount)} for ${say(r.category) || "an expense"}` },
  loans: { title: "New loan request", text: (r) => `asked for a ${say(r.loan_type) || "loan"} of ${inr(r.amount)}` },
  tickets: { title: "New helpdesk ticket", text: (r) => `raised: ${r.subject}` },
  exits: { title: "Resignation submitted", text: (r) => `submitted a ${say(r.exit_type) || "resignation"}${r.last_working_day ? `, last day ${dayRange(String(r.last_working_day))}` : ""}` },
  "comp-offs": { title: "New comp-off request", text: (r) => `asked for a comp-off for working on ${dayRange(String(r.worked_date))}` },
  "wfh-requests": { title: "New work from home request", text: (r) => `asked to work from home, ${dayRange(String(r.from_date), String(r.to_date))}` },
  "tax-declarations": { title: "Tax declaration submitted", text: (r) => `submitted a tax declaration for ${r.financial_year}` },
};

/** What the employee is told when one of their requests moves on. */
const OWNER_LABEL: Record<string, string> = {
  expenses: "expense claim", loans: "loan request", tickets: "helpdesk ticket", exits: "resignation",
  "comp-offs": "comp-off request", "wfh-requests": "work from home request", "tax-declarations": "tax declaration",
};

const userOf = async (admin: SupabaseClient, employeeId: unknown) =>
  employeeId ? (await admin.from("hr_employees").select("user_id").eq("id", employeeId as string).maybeSingle()).data?.user_id ?? null : null;

export async function notifyCreated(admin: SupabaseClient, ctx: AuthContext, resource: string, row: Row) {
  const id = row.id as string;
  const entity_type = `hrms_${resource}`;
  const req = REQUESTS[resource];
  if (req) {
    await notifyHR(admin, ctx.workspaceId, {
      type: "hr_request", title: req.title, body: `${await employeeName(admin, row.employee_id as string)} ${req.text(row)}`, entity_type, entity_id: id,
    }, [ctx.userId]);
  } else if (resource === "announcements") {
    const { data } = await admin.from("profiles").select("user_id").eq("workspace_id", ctx.workspaceId);
    await notifyUsers(admin, ctx.workspaceId, (data ?? []).map((p) => p.user_id as string), {
      type: "hr_request", title: "New announcement", body: String(row.title), entity_type, entity_id: id,
    }, [ctx.userId]);
  } else if (resource === "feedback") {
    await notifyUsers(admin, ctx.workspaceId, [await userOf(admin, row.to_employee_id)], {
      type: "hr_request", title: `${await employeeName(admin, row.employee_id as string)} sent you ${row.kind === "feedback" ? "feedback" : "praise"}`,
      body: String(row.message ?? ""), entity_type, entity_id: id,
    }, [ctx.userId]);
  } else if (resource === "reviews") {
    await notifyUsers(admin, ctx.workspaceId, [await userOf(admin, row.reviewer_employee_id ?? row.employee_id)], {
      type: "hr_request", title: "Review to complete", body: `Please complete the review for ${await employeeName(admin, row.employee_id as string)}`, entity_type, entity_id: id,
    }, [ctx.userId]);
  }
}

export async function notifyUpdated(admin: SupabaseClient, ctx: AuthContext, resource: string, before: Row, after: Row) {
  if (before.status === after.status) return;
  const entity_type = `hrms_${resource}`;
  const id = after.id as string;
  const owner = await userOf(admin, after.employee_id);

  if (resource === "reviews" && after.status === "submitted") {
    const who = (after.reviewer_employee_id ?? after.employee_id) as string;
    await notifyHR(admin, ctx.workspaceId, {
      type: "hr_request", title: "Review submitted", body: `${await employeeName(admin, who)} completed the review for ${await employeeName(admin, after.employee_id as string)}`, entity_type, entity_id: id,
    }, [ctx.userId]);
    return;
  }
  const label = OWNER_LABEL[resource];
  if (!label) return;
  const status = say(after.status);
  const reason = after.status === "rejected" && (after.rejection_reason ?? after.remarks) ? `: ${after.rejection_reason ?? after.remarks}` : "";
  if (ctx.userId !== owner) {
    await notifyUsers(admin, ctx.workspaceId, [owner], {
      type: "hr_request", title: `Your ${label} is ${status}`, body: `It was marked ${status}${reason}`, entity_type, entity_id: id,
    });
  }
  // The other admins hear how it was settled (or that the employee withdrew it).
  await notifyHR(admin, ctx.workspaceId, {
    type: "hr_request", title: `${label[0].toUpperCase()}${label.slice(1)} ${status}`,
    body: `${await employeeName(admin, after.employee_id as string)}'s ${label} was marked ${status}`, entity_type, entity_id: id,
  }, [ctx.userId, owner]);
}
