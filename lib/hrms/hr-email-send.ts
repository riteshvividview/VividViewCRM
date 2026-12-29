import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/brevo/client";
import { appUrl } from "@/lib/auth/server";
import { renderHrEmail, noticeWords, type HrEmailData, type HrEmailKind } from "./hr-emails";

/** The HR rules PDF sent with every welcome email. Kept in private storage so it can be replaced. */
export const HR_RULES_PATH = "templates/hr-rules-and-regulations.pdf";
export const HR_RULES_NAME = "Vivid View HR Rules and Regulations.pdf";

/** The logo must load from the internet, so a test run on localhost still uses the live site's copy. */
export const logoUrl = (req?: Request) => {
  const base = appUrl(req);
  return `${/localhost|127\.0\.0\.1/.test(base) ? "https://vivid-crm.vercel.app" : base}/email-logo.png`;
};
/** A plain-text copy of the email, for mail apps that don't show HTML (and for spam filters). */
export function plainText(html: string): string {
  return html.replace(/<head[\s\S]*?<\/head>/i, "").replace(/<div style="display:none[\s\S]*?<\/div>/i, "")
    .replace(/<(br|\/p|\/tr|\/div|\/li)\s*\/?>/gi, "\n").replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "").replace(/&#8377;/g, "Rs ").replace(/&#8217;/g, "'").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();
}
export const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const isEmail = (s: unknown): s is string => typeof s === "string" && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s.trim());

/** Personal and work email, without repeats. */
export function recipients(...list: (string | null | undefined)[]): string[] {
  return [...new Set(list.filter(isEmail).map((e) => e.trim().toLowerCase()))];
}

/** "09:45:00" -> "9:45 AM". */
export function clock(t?: string | null): string {
  const m = /^(\d\d?):(\d\d)/.exec(t ?? "");
  if (!m) return "9:45 AM";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Login email of an employee's account (their work email). */
export async function loginEmail(db: SupabaseClient, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const { data } = await db.auth.admin.getUserById(userId);
  return data?.user?.email ?? null;
}

/** Everything about an employee the emails can show. */
export async function employeeFacts(db: SupabaseClient, ws: string, id: string) {
  const { data: e } = await db.from("hr_employees")
    .select("id, user_id, full_name, designation, date_of_joining, personal_email, work_email, salary_ctc, salary_basic, probation_salary_ctc, probation_end_date, in_probation, notice_period_days, probation_notice_days, resignation_date, date_of_exit, reporting_manager_id, employment_type, status, profiles(full_name)")
    .eq("workspace_id", ws).eq("id", id).maybeSingle();
  if (!e) return null;
  const prof = (Array.isArray(e.profiles) ? e.profiles[0] : e.profiles) as { full_name?: string } | null;
  let manager: string | null = null;
  if (e.reporting_manager_id) {
    const { data: m } = await db.from("hr_employees").select("full_name, profiles(full_name)").eq("id", e.reporting_manager_id).maybeSingle();
    const mp = (Array.isArray(m?.profiles) ? m?.profiles[0] : m?.profiles) as { full_name?: string } | null;
    manager = mp?.full_name ?? m?.full_name ?? null;
  }
  // Personal, work (from Keka or the joining form) and the login they sign in with; repeats are dropped.
  const login = await loginEmail(db, e.user_id);
  return { ...e, name: prof?.full_name ?? e.full_name ?? "", manager, to: recipients(e.personal_email, e.work_email, login) };
}
export type EmployeeFacts = NonNullable<Awaited<ReturnType<typeof employeeFacts>>>;

/** Values for an email about an employee; `extra` (what the CEO typed) wins. */
export function dataFor(kind: HrEmailKind, e: EmployeeFacts, extra: HrEmailData = {}): HrEmailData {
  const base: HrEmailData = { date: todayIST(), name: e.name, designation: e.designation ?? "", joining_date: e.date_of_joining ?? "", reporting_to: e.manager ?? "Mr. Ritesh Poshetwar" };
  if (kind === "confirmation") Object.assign(base, { effective_date: todayIST(), annual_ctc: Number(e.salary_ctc ?? 0), notice_label: noticeWords(e.notice_period_days) });
  if (kind === "notice") {
    const probation = !!e.in_probation;
    Object.assign(base, { resignation_date: e.resignation_date ?? todayIST(), notice_start: e.resignation_date ?? todayIST(), last_working_day: e.date_of_exit ?? "",
      notice_label: noticeWords(probation ? e.probation_notice_days : e.notice_period_days, probation) });
  }
  if (kind === "promotion") Object.assign(base, { effective_date: todayIST(), annual_ctc: Number(e.salary_ctc ?? 0), new_designation: e.designation ?? "" });
  const clean = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  return { ...base, ...clean };
}

async function rulesPdf(db: SupabaseClient) {
  const { data } = await db.storage.from("hr-documents").download(HR_RULES_PATH);
  if (!data) throw new Error("The HR Rules PDF is missing from storage");
  return { name: HR_RULES_NAME, content: Buffer.from(await data.arrayBuffer()).toString("base64") };
}

/**
 * Sends one HR email and records it, so the CEO sees whether it went and can send it again.
 * With `retry` the same record is sent again (same values), otherwise a new one is made.
 */
export async function sendHrEmail(db: SupabaseClient, opts: {
  ws: string; kind: HrEmailKind; to: string[]; data: HrEmailData; actor: string; req?: Request;
  employeeId?: string | null; intakeId?: string | null; retry?: string;
}): Promise<{ id: string | null; status: "sent" | "failed"; error: string | null }> {
  // The onboarding link is never stored (only its hash is): a resend makes a new one.
  const { subject, html } = renderHrEmail(opts.kind, opts.data, logoUrl(opts.req));
  let id = opts.retry ?? null;
  if (!id) {
    const { data: row, error } = await db.from("hr_emails").insert({
      workspace_id: opts.ws, kind: opts.kind, employee_id: opts.employeeId ?? null, intake_id: opts.intakeId ?? null,
      to_emails: opts.to, subject, data: { ...opts.data, onboarding_link: undefined }, status: "pending", sent_by: opts.actor,
    }).select("id").single();
    if (error) return { id: null, status: "failed", error: "Email log unavailable. Run SQL 93." };
    id = row.id as string;
  }
  let err: string | null = null;
  try {
    if (!opts.to.length) throw new Error("No email address on their profile");
    const attachments = opts.kind === "welcome" ? [await rulesPdf(db)] : undefined;
    await sendEmail({ to: opts.to, subject, htmlContent: html, textContent: plainText(html), attachments, replyTo: "contact@thevividview.in", senderName: "Vivid View" });
  } catch (e) {
    err = (e as Error).message?.slice(0, 300) || "Could not send";
  }
  await db.from("hr_emails").update({ status: err ? "failed" : "sent", error: err, sent_at: err ? null : new Date().toISOString(), sent_by: opts.actor, to_emails: opts.to, subject })
    .eq("id", id).eq("workspace_id", opts.ws);
  return { id, status: err ? "failed" : "sent", error: err };
}

/**
 * A fresh onboarding link for an open invitation: the old link stops working.
 * Only the hash is stored, so a resent welcome email always carries a new link.
 */
export async function freshJoinLink(db: SupabaseClient, ws: string, intakeId: string, req?: Request): Promise<string | null> {
  const { createHash, randomBytes } = await import("node:crypto");
  const token = randomBytes(32).toString("hex");
  const { data } = await db.from("hr_intake").update({ token_hash: createHash("sha256").update(token).digest("hex") })
    .eq("workspace_id", ws).eq("id", intakeId).eq("state", "open").gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
  return data ? `${appUrl(req)}/join#${token}` : null;
}
