"use client";
import { useEffect, useState } from "react";
import { groups, type Answers } from "@/lib/hrms/intake";
import { Button } from "@/components/ui/button";
import { DesignationSelect } from "@/components/hrms/designation-select";
import { STAGES, probationEnd, stageInfo } from "@/lib/hrms/stages";
import Link from "next/link";
import { toast } from "sonner";

type Item = {
  id: string;
  name: string;
  created_at: string;
  expires_at: string;
  state: string;
  invitee_name?: string | null;
  opened_at?: string | null;
  submitted_at?: string | null;
  personal_email?: string | null;
  welcome?: { id: string; status: string; error: string | null; sent_at: string | null } | null;
};
export type Plan = {
  designation?: string | null; report_to?: string | null; date_of_joining?: string | null; stage?: string | null; probation_end_date?: string | null;
  salary_ctc?: number | null; salary_basic?: number | null; probation_salary_ctc?: number | null; probation_salary_basic?: number | null;
};
const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const NEW_INVITE = { name: "", personal_email: "", designation: "", report_to: "Mr. Ritesh Poshetwar", date_of_joining: todayIST(), stage: "probation_full", probation_end_date: "", probation_salary_ctc: "", salary_ctc: "" };
/** Shows an HR email inside the page (no new tab, so a popup blocker can't stop it). */
export async function showEmailPreview(url: string) {
  const r = await fetch(url, { cache: "no-store" }).catch(() => null);
  const html = r ? await r.text() : "";
  if (!r?.ok) { toast.error(html.length < 200 && html ? `Preview failed: ${html}` : "Preview failed. Check your connection and try again."); return; }
  document.getElementById("vv-email-preview")?.remove();
  const wrap = document.createElement("div");
  wrap.id = "vv-email-preview";
  // pointer-events: an open dialog turns them off for the rest of the page.
  wrap.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:16px;pointer-events:auto";
  const box = document.createElement("div");
  box.style.cssText = "background:#fff;border-radius:12px;width:min(680px,100%);height:min(92vh,1100px);display:flex;flex-direction:column;overflow:hidden;pointer-events:auto";
  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #e5e7eb;font:600 14px Poppins,sans-serif";
  bar.textContent = "Email preview";
  const close = document.createElement("button");
  close.textContent = "Close";
  close.style.cssText = "border:1px solid #d1d5db;border-radius:6px;padding:4px 12px;font:500 13px Poppins,sans-serif;background:#fff;cursor:pointer";
  const frame = document.createElement("iframe");
  frame.title = "Email preview";
  frame.setAttribute("sandbox", "allow-popups");
  frame.style.cssText = "flex:1;border:0;width:100%";
  frame.srcdoc = html;
  const done = () => { wrap.remove(); document.removeEventListener("keydown", esc, true); };
  const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); done(); } };
  close.onclick = done;
  wrap.onclick = (e) => { if (e.target === wrap) done(); };
  document.addEventListener("keydown", esc, true);
  bar.appendChild(close); box.append(bar, frame); wrap.appendChild(box); document.body.appendChild(wrap);
}
/** Opens an HR email as it will look, with the values typed so far. */
export function previewEmail(kind: string, data: object, employeeId?: string) {
  const q = new URLSearchParams({ preview: kind, data: JSON.stringify(data) });
  if (employeeId) q.set("employee_id", employeeId);
  void showEmailPreview("/api/hrms/emails?" + q.toString());
}
const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export type Submission = {
  id: string;
  email: string;
  personal_email?: string | null;
  plan?: Plan | null;
  answers: Answers;
  documents: Answers;
  matches?: { id: string; name: string; code: string; status: string }[];
  suggested_code?: string;
};
const path = "/api/hrms/intake";
async function request(query = "", body?: object) {
  const response = await fetch(
    path + query,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
function useQueue() {
  const [items, setItems] = useState<Item[]>([]),
    [error, setError] = useState("");
  async function refresh() {
    try {
      setItems((await request()).items);
      setError("");
    } catch {
      setError("Unable to load invitations. Check SQL 79 or refresh.");
    }
  }
  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 45000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return { items, error, refresh };
}
export function IntakeNotice() {
  const { items } = useQueue();
  const count = items.filter((i) => i.state === "submitted").length;
  return count ? (
    <Link
      href="/dashboard/hrms/employees/new"
      className="block rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-800"
    >
      {count} onboarding {count === 1 ? "submission" : "submissions"} awaiting
      review →
    </Link>
  ) : null;
}
function Documents({ files }: { files: Answers }) {
  return (
    <div className="flex flex-wrap gap-3">
      {Object.entries(files || {}).map(([label, src]) => (
        <details key={label} className="w-full">
          <summary className="cursor-pointer text-sm text-blue-700">
            View {label}
          </summary>
          {/\.(heic|heif)\?/i.test(src) ? (
            <a href={src} target="_blank" rel="noopener noreferrer" className="mt-2 block text-blue-700 underline">Download {label} (iPhone photo)</a>
          ) : src.startsWith("data:application/pdf") || /\.pdf\?/i.test(src) ? (
            <object data={src} type="application/pdf" className="mt-2 h-[32rem] w-full rounded border" aria-label={label}>
              <a href={src} download={label + ".pdf"} className="text-blue-700 underline">Download {label} PDF</a>
            </object>
          ) : (
            <img src={src} alt={label} className="mt-2 max-h-96 max-w-full object-contain" />
          )}
        </details>
      ))}
    </div>
  );
}
export function IntakeDocuments({ employee }: { employee: string }) {
  const [files, setFiles] = useState<Answers>({});
  useEffect(() => {
    let current = true;
    setFiles({});
    request("?employee=" + employee)
      .then((row) => {
        if (current) setFiles(row.documents || {});
      })
      .catch(() => {
        if (current) toast.error("Unable to load onboarding documents.");
      });
    return () => {
      current = false;
    };
  }, [employee]);
  return Object.keys(files).length ? (
    <section className="rounded-xl border bg-white p-5">
      <h3 className="mb-3 font-semibold">Onboarding documents</h3>
      <Documents files={files} />
    </section>
  ) : null;
}
export function Review({ row }: { row: Submission }) {
  return (
    <section className="space-y-4 p-6 text-sm">
      <h2 className="font-semibold">Submitted by {row.answers.full_name}</h2>
      <p className="break-all text-blue-700">{row.email} · Email verified</p>
      {!!row.matches?.length && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
          <p className="font-medium">This may be someone already on record (same PAN, email or phone):</p>
          <ul className="mt-1 list-disc pl-5">
            {row.matches.map((m) => (
              <li key={m.id}>
                <Link className="underline" href={"/dashboard/hrms/employees/" + m.id} target="_blank">{m.name} ({m.code})</Link> · {m.status}
              </li>
            ))}
          </ul>
          <p className="mt-1">For a returning employee, open their profile and use Revive or Rehire, then discard this submission.</p>
        </div>
      )}
      {groups.map(([title, fields]) => (
        <div key={title}>
          <h3 className="mb-2 font-medium">{title}</h3>
          <dl className="grid gap-3 sm:grid-cols-2">
            {fields.map(
              ([k, label]) =>
                row.answers[k] && (
                  <div key={k}>
                    <dt className="text-xs text-gray-500">{label}</dt>
                    <dd className="break-words">{row.answers[k]}</dd>
                  </div>
                ),
            )}
          </dl>
        </div>
      ))}
      <Documents files={row.documents} />
      <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
        Confirm the applicant’s identity and bank details independently. For a
        returning employee, use Revive on their existing profile.
      </p>
    </section>
  );
}
export function IntakeQueue({
  manual,
  review,
}: {
  manual: () => void;
  review: (row: Submission) => void;
}) {
  const { items, error, refresh } = useQueue();
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [inv, setInv] = useState(NEW_INVITE),
    [sentTo, setSentTo] = useState<{ ok: boolean; error: string | null } | null>(null),
    [linkFor, setLinkFor] = useState("");
  const setI = (k: keyof typeof NEW_INVITE, v: string) => setInv((f) => ({ ...f, [k]: v }));
  const probation = !!stageInfo(inv.stage)?.in_probation;
  const planOf = () => ({
    designation: inv.designation, report_to: inv.report_to, date_of_joining: inv.date_of_joining, stage: inv.stage,
    probation_end_date: probation ? inv.probation_end_date || (inv.date_of_joining ? probationEnd(inv.date_of_joining) : "") : "",
    salary_ctc: inv.salary_ctc, probation_salary_ctc: probation ? inv.probation_salary_ctc : "",
  });
  const inviteReady = inv.name.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inv.personal_email.trim()) && !!inv.date_of_joining;
  async function act(action: string, id?: string) {
    if (action === "revoke" && !confirm("Disable this invitation?")) return;
    if (
      action === "reject" &&
      !confirm(
        "Permanently discard the submitted details and documents? Send a new link for corrections.",
      )
    )
      return;
    setBusy(true);
    try {
      if (action === "review") {
        review(await request("?id=" + id));
        return;
      }
      if (action === "resend") {
        await fetch("/api/hrms/emails", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resend", id }) })
          .then(async (r) => { const d = await r.json(); if (!r.ok) throw Error(d.error); });
        toast.success("Welcome email sent again with a new link. The old link no longer works.");
        await refresh();
        return;
      }
      if (action === "issue" && !inviteReady) { toast.error("Enter the name, personal email and joining date"); return; }
      const data = await request("", { action, id, ...(action === "issue" ? { name: inv.name.trim(), personal_email: inv.personal_email.trim(), plan: planOf() } : {}) });
      if (action === "issue") {
        setLink(location.origin + "/join#" + data.token); setLinkFor(inv.name.trim());
        setSentTo({ ok: !!data.emailed, error: data.email_error });
        if (data.emailed) toast.success(`Welcome email sent to ${inv.personal_email.trim()}`);
        else toast.error("The welcome email could not be sent. Copy the link below or send it again from the list.");
        setInv(NEW_INVITE);
      } else setLink("");
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link className="text-sm text-slate-500" href="/dashboard/hrms/employees">
        ← Employees
      </Link>
      <h1 className="text-2xl font-semibold">Add Employee</h1>
      <section className="space-y-4 rounded-xl border border-blue-100 bg-white p-6">
        <h2 className="text-lg font-semibold">Invite an employee</h2>
        <p className="text-sm text-slate-600">
          They get the welcome email at their personal email, with the HR Rules attached and a private link to the
          onboarding form. You review what they send, then they are added. Links expire in seven days.
        </p>
        {link ? (
          <div className="space-y-3 rounded-lg bg-blue-50 p-4">
            <p className="text-sm">
              {sentTo?.ok
                ? <><b>Welcome email sent to {linkFor}.</b> The onboarding link is in it. A copy is below if they can&apos;t find the email.</>
                : <><b>The welcome email to {linkFor} was not sent</b>{sentTo?.error ? ` (${sentTo.error})` : ""}. Copy the link and share it privately, or send the email again from the list below.</>}
            </p>
            <input
              aria-label="Private onboarding link"
              className="w-full rounded border p-2 text-sm"
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
            />
            <Button
              onClick={() =>
                navigator.clipboard
                  .writeText(link)
                  .then(() => toast.success("Link copied"))
                  .catch(() => toast.error("Select and copy the link manually"))
              }
            >
              Copy link
            </Button>
            <Button variant="ghost" onClick={() => { setLink(""); setSentTo(null); }}>
              Done
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Name *</span>
                <input className="w-full rounded-md border px-3 py-2 text-sm" placeholder="Full name" maxLength={120}
                  value={inv.name} onChange={(e) => setI("name", e.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Personal email *</span>
                <input type="email" className="w-full rounded-md border px-3 py-2 text-sm" placeholder="name@gmail.com"
                  value={inv.personal_email} onChange={(e) => setI("personal_email", e.target.value)} />
              </label>
              <div className="space-y-1 text-sm">
                <span className="font-medium">Designation</span>
                <DesignationSelect value={inv.designation} onChange={(v) => setI("designation", v)} />
              </div>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Report to (first day)</span>
                <input className="w-full rounded-md border px-3 py-2 text-sm" maxLength={120}
                  value={inv.report_to} onChange={(e) => setI("report_to", e.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Joining date *</span>
                <input type="date" className="w-full rounded-md border px-3 py-2 text-sm"
                  value={inv.date_of_joining} onChange={(e) => setI("date_of_joining", e.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Joins as</span>
                <select className="w-full rounded-md border px-3 py-2 text-sm" value={inv.stage} onChange={(e) => setI("stage", e.target.value)}>
                  {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              {probation && (
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Probation ends</span>
                  <input type="date" className="w-full rounded-md border px-3 py-2 text-sm"
                    value={inv.probation_end_date || (inv.date_of_joining ? probationEnd(inv.date_of_joining) : "")}
                    onChange={(e) => setI("probation_end_date", e.target.value)} />
                  <span className="block text-xs text-slate-500">3 months from joining unless you change it</span>
                </label>
              )}
              {probation && (
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Annual CTC in probation (&#8377;)</span>
                  <input inputMode="numeric" className="w-full rounded-md border px-3 py-2 text-sm" placeholder="e.g. 240000"
                    value={inv.probation_salary_ctc} onChange={(e) => setI("probation_salary_ctc", e.target.value.replace(/[^\d]/g, ""))} />
                </label>
              )}
              <label className="space-y-1 text-sm">
                <span className="font-medium">{probation ? "Annual CTC after probation (\u20b9)" : "Annual CTC (\u20b9)"}</span>
                <input inputMode="numeric" className="w-full rounded-md border px-3 py-2 text-sm" placeholder="e.g. 300000"
                  value={inv.salary_ctc} onChange={(e) => setI("salary_ctc", e.target.value.replace(/[^\d]/g, ""))} />
                <span className="block text-xs text-slate-500">Basic is 50% of CTC unless you change it when you review</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !!error || !inviteReady} onClick={() => act("issue")}>
                Send welcome email
              </Button>
              <Button variant="outline" disabled={!inv.name.trim()} onClick={() => previewEmail("welcome", { name: inv.name.trim(), designation: inv.designation, report_to: inv.report_to, joining_date: inv.date_of_joining, onboarding_link: location.origin + "/join" })}>
                Preview email
              </Button>
            </div>
          </div>
        )}
        <button className="block text-sm text-blue-700" onClick={manual}>
          Enter details manually instead
        </button>
      </section>
      <section className="divide-y rounded-xl border bg-white px-5">
        <div className="flex items-center justify-between py-4">
          <h2 className="font-semibold">Invitations & reviews</h2>
          <button className="text-sm text-blue-700" onClick={refresh}>
            Refresh
          </button>
        </div>
        {error && <p className="py-4 text-sm text-red-700">{error}</p>}
        {!items.length && !error && (
          <p className="py-5 text-sm text-slate-500">
            No outstanding invitations.
          </p>
        )}
        {items.map((i) => (
          <div
            key={i.id}
            className="flex flex-wrap items-center justify-between gap-2 py-4"
          >
            <div className="min-w-0 break-words text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <strong>Invitation for {i.invitee_name || i.name || "an employee"}</strong>
                {i.state === "submitted" ? (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Details received</span>
                ) : i.opened_at ? (
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">Link opened</span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Not opened yet</span>
                )}
              </div>
              {i.welcome ? (
                <p className={"text-xs " + (i.welcome.status === "sent" ? "text-green-700" : "text-red-700")}>
                  {i.welcome.status === "sent"
                    ? `Welcome email sent${i.personal_email ? " to " + i.personal_email : ""}${i.welcome.sent_at ? " · " + when(i.welcome.sent_at) : ""}`
                    : `Welcome email not sent${i.welcome.error ? ": " + i.welcome.error : ""}`}
                  {" "}
                  <button className="text-blue-700 underline" onClick={() => void showEmailPreview("/api/hrms/emails?preview=welcome&id=" + i.welcome!.id)}>Preview</button>
                  {i.state === "open" && <> · <button className="text-blue-700 underline" disabled={busy} onClick={() => act("resend", i.welcome!.id)}>Send again</button></>}
                </p>
              ) : null}
              <p className="text-xs text-slate-500">
                Created {when(i.created_at)}
                {i.opened_at ? ` · Opened ${when(i.opened_at)}` : ""}
                {i.state === "submitted"
                  ? ` · Submitted ${i.submitted_at ? when(i.submitted_at) : ""}`
                  : ` · Expires ${new Date(i.expires_at).toLocaleDateString("en-IN")}`}
              </p>
              {i.state === "submitted" && (
                <p className="mt-1 text-xs text-green-700">
                  {i.name && i.invitee_name && i.name !== i.invitee_name ? `Submitted as ${i.name}. ` : ""}
                  Details fetched. The link closed itself on submit, so nobody else can use it. Review to set role, shift and salary.
                </p>
              )}
            </div>
            {i.state === "submitted" ? (
              <div>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => act("reject", i.id)}
                >
                  Discard
                </Button>
                <Button disabled={busy} onClick={() => act("review", i.id)}>
                  Review
                </Button>
              </div>
            ) : (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => act("revoke", i.id)}
              >
                Revoke
              </Button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
