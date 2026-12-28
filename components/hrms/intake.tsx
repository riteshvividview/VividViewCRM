"use client";
import { useEffect, useState } from "react";
import { groups, type Answers } from "@/lib/hrms/intake";
import { Button } from "@/components/ui/button";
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
};
const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export type Submission = {
  id: string;
  email: string;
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
    [name, setName] = useState(""),
    [linkFor, setLinkFor] = useState("");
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
      if (action === "issue" && name.trim().length < 2) { toast.error("Enter the employee's name first"); return; }
      const data = await request("", { action, id, ...(action === "issue" ? { name: name.trim() } : {}) });
      if (action === "issue") { setLink(location.origin + "/join#" + data.token); setLinkFor(name.trim()); setName(""); }
      else setLink("");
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
          Send a private link for one person to fill in their details. You’ll
          review them and set their role, shift and pay. Links expire in seven
          days.
        </p>
        {link ? (
          <div className="space-y-3 rounded-lg bg-blue-50 p-4">
            <p className="text-sm">
              {linkFor ? <><b>Link for {linkFor}.</b>{" "}</> : null}Copy now and share privately. The link won’t be shown again after
              you leave.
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
            <Button variant="ghost" onClick={() => setLink("")}>
              Done
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1 space-y-1 text-sm">
              <span className="font-medium">Employee name</span>
              <input
                className="w-full rounded-md border px-3 py-2 text-sm"
                placeholder="Who is this link for?"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && act("issue")}
              />
            </label>
            <Button disabled={busy || !!error || name.trim().length < 2} onClick={() => act("issue")}>
              Generate onboarding link
            </Button>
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
              <p className="text-xs text-slate-500">
                Sent {when(i.created_at)}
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
