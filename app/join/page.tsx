"use client";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAddressBook, faAt, faBuildingColumns, faCheck, faCircle, faCircleExclamation, faCloudArrowUp, faEnvelopeCircleCheck, faFileImage, faGraduationCap, faLock, faUser } from "@fortawesome/free-solid-svg-icons";
import { useEffect, useState } from "react";
import { groups, validate, readAnswers, DOC_SLOTS, checkDocs, isWorkEmail, WORK_EMAIL_RULE, DOC_TYPES, DOC_MAX_BYTES } from "@/lib/hrms/intake";
import { createClient } from "@/lib/supabase/client";

const HINTS: Record<string, string> = {
  full_name: "As printed on your PAN card", phone: "98765 43210", current_address: "House no, street, area, city, PIN",
  emergency_contact_phone: "98765 43210", emergency_contact_relation: "Father, mother, spouse…",
  pan_number: "ABCDE1234F", aadhaar_number: "1234 5678 9012", uan_number: "12 digits", bank_account_number: "Digits only",
  bank_ifsc: "HDFC0001234", qualification: "B.Tech, BFA, Diploma…", institution: "College name",
};
const AUTOFILL: Record<string, string> = { full_name: "name", phone: "tel", date_of_birth: "bday", current_address: "street-address" };
const UPPER = new Set(["pan_number", "bank_ifsc"]);
const today = new Date().toISOString().slice(0, 10);
type Doc = { name: string; type: string; status: "uploading" | "done" | "error"; path?: string; note?: string };
// Some phones leave the file type empty: work it out from the name.
const TYPE_BY_EXT: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" };

export default function Join() {
  const [token, setToken] = useState(""),
    [stage, setStage] = useState("loading"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sent, setSent] = useState(false),
    [workEmail, setWorkEmail] = useState(""),
    [wait, setWait] = useState(0),
    [files, setFiles] = useState<Record<string, Doc>>({});
  const uploading = Object.values(files).some((d) => d.status === "uploading");
  // Each document uploads as soon as it is chosen, straight to private storage.
  async function upload(slot: string, f: File) {
    const type = f.type || TYPE_BY_EXT[f.name.split(".").pop()?.toLowerCase() ?? ""] || "";
    const set = (d: Doc) => setFiles((m) => ({ ...m, [slot]: d }));
    if (!DOC_TYPES[type]) { set({ name: f.name, type, status: "error", note: "Upload a PDF or a photo (JPEG, PNG, WEBP or HEIC)." }); return; }
    if (f.size > DOC_MAX_BYTES) { set({ name: f.name, type, status: "error", note: "This file is over 25 MB. Please choose a smaller one." }); return; }
    set({ name: f.name, type, status: "uploading" });
    try {
      const data = new FormData();
      data.set("action", "upload"); data.set("token", token); data.set("slot", slot); data.set("type", type); data.set("size", String(f.size));
      const res = await fetch("/api/join", { method: "POST", body: data, credentials: "omit" });
      const json = await res.json();
      if (!res.ok) throw Error(json.error);
      const { error: e } = await createClient().storage.from("hr-documents").uploadToSignedUrl(json.path, json.token, f, { contentType: type, upsert: true });
      if (e) throw Error("The upload did not finish. Please choose the file again.");
      set({ name: f.name, type, status: "done", path: json.path });
    } catch (err) {
      set({ name: f.name, type, status: "error", note: (err as Error).message || "The upload did not finish. Please choose the file again." });
    }
  }
  // A new code can be sent once a minute: count down, then allow Resend.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  async function post(action: string, key: string, data = new FormData()) {
    data.set("action", action);
    data.set("token", key);
    const res = await fetch("/api/join", {
      method: "POST",
      body: data,
      credentials: "omit",
    });
    if (!res.ok) throw Error((await res.json()).error);
  }
  useEffect(() => {
    const key = location.hash.slice(1);
    setToken(key);
    post("check", key)
      .then(() => setStage("form"))
      .catch((e) => {
        setError(e.message);
        setStage("closed");
      });
  }, []);
  async function run(action: string, form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const data = new FormData();
      const email = (form.elements.namedItem("email") as HTMLInputElement).value;
      if (!isWorkEmail(email)) throw Error(WORK_EMAIL_RULE);
      if (action === "send") {
        data.set("email", email);
        await post(action, token, data);
        setSent(true);
        setWait(60);
      } else {
        const all = new FormData(form);
        if (uploading) throw Error("Wait for your documents to finish uploading.");
        const kinds: Record<string, string> = {};
        for (const k of DOC_SLOTS) {
          const d = files[k];
          if (d?.status === "done" && d.path) { kinds[k] = d.type; all.set("doc:" + k, d.path); }
        }
        const issue = validate(readAnswers(all)) || checkDocs(kinds);
        if (issue) throw Error(issue);
        await post(action, token, all);
        history.replaceState(null, "", "/join");
        setStage("done");
        setToken("");
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (/wait a minute/i.test(msg)) { setWait(60); setSent(true); setError(""); return; }
      setError(msg);
    } finally {
      setBusy(false);
    }
  }
  const field =
    "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10";
  const icons = [faUser, faAddressBook, faBuildingColumns, faGraduationCap];
  const card = "rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7";
  return (
    <main className="min-h-screen bg-gradient-to-b from-blue-50 via-slate-50 to-slate-100 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="overflow-hidden rounded-2xl bg-gradient-to-br from-blue-700 to-indigo-700 p-7 text-white shadow-lg">
          <div className="flex items-center gap-3">
            <img src="/vividviewlogo.png" alt="" className="h-10 w-10 object-contain" />
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-100">Vivid View · Onboarding</p>
          </div>
          <h1 className="mt-5 text-3xl font-semibold">
            {stage === "done" ? "Details submitted" : stage === "closed" ? "Link unavailable" : "Your employee details"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-blue-100">
            {stage === "done"
              ? "Your manager will review your submission. You can close this page."
              : stage === "loading"
                ? "Checking invitation…"
                : stage === "closed"
                  ? error
                  : "Use your own details. Your manager will add your role, start date and pay. Complete the form in one session."}
          </p>
          {stage === "form" && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs">
              <FontAwesomeIcon icon={faLock} /> Your details go only to Vivid View management
            </p>
          )}
        </header>
        {stage === "done" && (
          <div className={`${card} flex items-center gap-4`}>
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-xl text-green-700"><FontAwesomeIcon icon={faCheck} /></span>
            <p className="text-sm text-slate-600">Once approved, open the Vivid View login page, choose <b>Forgot password</b> and enter the email you verified to set your password.</p>
          </div>
        )}
        {stage === "form" && (
          <form
            className="space-y-6"
            onSubmit={(e) => {
              e.preventDefault();
              run("submit", e.currentTarget);
            }}
          >
            <section className={`${card} border-blue-200`}>
              <h2 className="mb-2 flex items-center gap-3 text-lg font-semibold">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-sm text-white"><FontAwesomeIcon icon={faAt} /></span>
                <span><span className="mr-2 text-sm font-medium text-slate-400">Step 1</span>Create your work email first</span>
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Your login is a <b>work email</b>, not your personal one. Create a new Google account just for work, with <b>vividview</b> in it, for example <b>rahul.thevividview@gmail.com</b>. If you were given a company address such as <b>rahul@thevividview.in</b>, use that.
              </p>
              <a href="https://accounts.google.com/signup" target="_blank" rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-2 rounded-lg border border-blue-700 px-3 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50">
                Create a Google account
              </a>
              <label className="mt-5 grid gap-1.5 text-sm font-medium text-slate-700">
                <span>Your work email<span className="text-red-600"> *</span></span>
                <input type="email" name="email" required placeholder="name.thevividview@gmail.com" className={field}
                  onChange={(e) => { setSent(false); setWorkEmail(e.target.value); }} />
                {workEmail && !isWorkEmail(workEmail) && (
                  <span className="text-xs font-normal text-red-600">It must contain &quot;vividview&quot;. Personal emails are not allowed.</span>
                )}
              </label>
            </section>
            {groups.map(([title, fields], i) => (
              <section key={title} className={card}>
                <h2 className="mb-5 flex items-center gap-3 text-lg font-semibold">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-sm text-blue-700">
                    <FontAwesomeIcon icon={icons[i] ?? faCircle} />
                  </span>
                  <span><span className="mr-2 text-sm font-medium text-slate-400">0{i + 1}</span>{title}</span>
                </h2>
                <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
                  {fields.map(([k, label, type, optional]) => (
                    <label key={k} className={`grid min-w-0 gap-1.5 text-sm font-medium text-slate-700 ${k.includes("address") ? "sm:col-span-2" : ""}`}>
                      <span>{label}{optional ? <span className="ml-1 font-normal text-slate-400">(optional)</span> : <span className="text-red-600"> *</span>}</span>
                      {type?.includes("|") ? (
                        <select name={k} className={field} required={!optional}>
                          <option value="">Choose</option>
                          {type.split("|").map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          name={k}
                          type={type || "text"}
                          required={!optional}
                          inputMode={["aadhaar_number", "uan_number", "bank_account_number"].includes(k) ? "numeric" : undefined}
                          maxLength={k === "aadhaar_number" ? 14 : k === "pan_number" ? 10 : k === "bank_ifsc" ? 11 : k.includes("address") ? 500 : 120}
                          placeholder={HINTS[k]}
                          autoComplete={AUTOFILL[k] ?? "off"}
                          max={type === "date" && k !== "end_date" ? today : undefined}
                          onInput={UPPER.has(k) ? (e) => { const t = e.currentTarget; t.value = t.value.toUpperCase(); } : undefined}
                          className={`${field} ${UPPER.has(k) ? "uppercase tracking-wide" : ""}`}
                        />
                      )}
                    </label>
                  ))}
                  {i === 2 && (
                    <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                      <span>Repeat account number<span className="text-red-600"> *</span></span>
                      <input required inputMode="numeric" name="confirm_account" className={field} />
                    </label>
                  )}
                </div>
              </section>
            ))}
            <section className={card}>
              <h2 className="mb-2 flex items-center gap-3 text-lg font-semibold">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-sm text-blue-700"><FontAwesomeIcon icon={faFileImage} /></span>
                Supporting documents
              </h2>
              <p className="mb-5 text-sm text-slate-500">
                Upload your PAN card and full Aadhaar card. Photos (JPEG, PNG or iPhone photos) need both front and back. A PDF can hold both sides in one file, so the back slot is then optional. Any size up to 25 MB.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {DOC_SLOTS.map((k) => {
                  const d = files[k];
                  const tone = d?.status === "done" ? "border-green-400 bg-green-50/60" : d?.status === "error" ? "border-red-300 bg-red-50/60" : "border-slate-300 bg-slate-50";
                  return (
                    <label key={k} className={`grid cursor-pointer gap-2 rounded-xl border-2 border-dashed p-4 text-sm font-medium text-slate-700 transition hover:border-blue-400 hover:bg-blue-50/50 ${tone}`}>
                      <span className="flex items-center gap-2">
                        <FontAwesomeIcon icon={d?.status === "done" ? faCheck : d?.status === "error" ? faCircleExclamation : faCloudArrowUp}
                          className={d?.status === "done" ? "text-green-600" : d?.status === "error" ? "text-red-600" : "text-blue-600"} />{k}
                        <span className={`ml-auto text-xs font-normal ${d?.status === "error" ? "text-red-600" : d?.status === "done" ? "text-green-700" : "text-slate-500"}`}>
                          {d?.status === "uploading" ? "Uploading…" : d?.status === "done" ? "Uploaded" : d?.status === "error" ? "Not uploaded" : ""}
                        </span>
                      </span>
                      <input type="file" accept="application/pdf,image/*" disabled={busy}
                        onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) upload(k, f); }}
                        className="w-full min-w-0 text-xs text-slate-500 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-700 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white" />
                      {d?.note && <span className="text-xs font-normal text-red-600">{d.note}</span>}
                    </label>
                  );
                })}
              </div>
            </section>
            <section className={`${card} space-y-5`}>
              <div>
                <h2 className="flex items-center gap-3 text-lg font-semibold">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-sm text-blue-700"><FontAwesomeIcon icon={faEnvelopeCircleCheck} /></span>
                  Verify your email
                </h2>
                <p className="mt-2 text-sm text-slate-500">We send a code to your work email from step 1. It becomes your Vivid View login.</p>
              </div>
              <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1 break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-normal text-slate-600">{workEmail || "Enter your work email in step 1"}</span>
                  <button
                    type="button"
                    disabled={busy || wait > 0}
                    className="shrink-0 rounded-lg border border-blue-700 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 disabled:opacity-50"
                    onClick={(e) => run("send", e.currentTarget.form!)}
                  >
                    {wait > 0 ? `Resend in 0:${String(wait).padStart(2, "0")}` : sent ? "Resend code" : "Send code"}
                  </button>
                </div>
              </label>
              {sent && (
                <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                  <span>Enter the 6-digit code sent to your email (valid 10 minutes)</span>
                  <input required name="code" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                    className={`${field} max-w-[12rem] text-center font-mono text-lg tracking-[0.4em]`} />
                </label>
              )}
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <input type="checkbox" required name="consent" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-blue-700" />
                <span>I confirm my details are accurate and agree to their use for employment and payroll.</span>
              </label>
              {error && (
                <p role="alert" className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  <FontAwesomeIcon icon={faCircleExclamation} />{error}
                </p>
              )}
              <button
                className="w-full rounded-xl bg-blue-700 p-3.5 font-semibold text-white shadow-md transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!sent || busy || uploading}
              >
                {busy ? "Please wait…" : "Submit for review"}
              </button>
              {!sent && <p className="text-center text-xs text-slate-400">Verify your email to enable submit.</p>}
            </section>
          </form>
        )}
      </div>
    </main>
  );
}
