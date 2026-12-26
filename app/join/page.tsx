"use client";
import { useEffect, useState } from "react";
import { groups, validate, readAnswers } from "@/lib/hrms/intake";

export default function Join() {
  const [token, setToken] = useState(""),
    [stage, setStage] = useState("loading"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sent, setSent] = useState(false);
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
      if (action === "send") {
        data.set(
          "email",
          (form.elements.namedItem("email") as HTMLInputElement).value,
        );
        await post(action, token, data);
        setSent(true);
      } else {
        const all = new FormData(form);
        const issue = validate(readAnswers(all));
        if (issue) throw Error(issue);
        await post(action, token, all);
        history.replaceState(null, "", "/join");
        setStage("done");
        setToken("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-2xl space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
            Vivid View · Onboarding
          </p>
          <h1 className="mt-2 text-3xl font-semibold">
            {stage === "done"
              ? "Details submitted"
              : stage === "closed"
                ? "Link unavailable"
                : "Your employee details"}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {stage === "done"
              ? "Your manager will review your submission. You can close this page."
              : stage === "loading"
                ? "Checking invitation…"
                : stage === "closed"
                  ? error
                  : "Use your own details. Your manager will add your role, start date and pay. Complete the form in one session."}
          </p>
        </header>
        {stage === "form" && (
          <form
            className="space-y-5 [&_section]:rounded-xl [&_section]:border [&_section]:border-slate-200 [&_section]:bg-white [&_section]:p-5 [&_label]:text-sm [&_input]:min-w-0 [&_input]:max-w-full [&_input]:rounded-md [&_input]:border [&_input]:p-2 [&_select]:rounded-md [&_select]:border [&_select]:p-2"
            onSubmit={(e) => {
              e.preventDefault();
              run("submit", e.currentTarget);
            }}
          >
            {groups.map(([title, fields], i) => (
              <section key={title}>
                <h2 className="mb-4 font-semibold">
                  <span className="mr-2 text-blue-700">0{i + 1}</span>
                  {title}
                </h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  {fields.map(([k, label, type, optional]) => (
                    <label key={k} className="grid min-w-0 gap-1">
                      {label}
                      {optional ? "" : " *"}
                      {type?.includes("|") ? (
                        <select name={k}>
                          <option value="">Choose if applicable</option>
                          {type.split("|").map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          name={k}
                          type={type || "text"}
                          required={!optional}
                          inputMode={
                            [
                              "aadhaar_number",
                              "uan_number",
                              "bank_account_number",
                            ].includes(k)
                              ? "numeric"
                              : undefined
                          }
                          maxLength={
                            k === "aadhaar_number"
                              ? 4
                              : k.includes("address")
                                ? 500
                                : 120
                          }
                        />
                      )}
                    </label>
                  ))}
                  {i === 2 && (
                    <label className="grid gap-1">
                      Repeat account number *
                      <input
                        required
                        inputMode="numeric"
                        name="confirm_account"
                      />
                    </label>
                  )}
                </div>
              </section>
            ))}
            <section className="space-y-4">
              <h2 className="font-semibold">Supporting documents</h2>
              <p className="text-sm">
                Optional PNG or JPEG, up to 1.2 MB each. Only upload a masked
                Aadhaar with the first eight digits and QR code hidden.
              </p>
              {["PAN", "Masked Aadhaar"].map((k) => (
                <label key={k} className="grid gap-1">
                  {k}
                  <input type="file" name={k} accept="image/jpeg,image/png" />
                </label>
              ))}
            </section>
            <section className="space-y-4">
              <h2 className="font-semibold">Verify your email</h2>
              <label className="grid gap-1">
                Email for your login *
                <input
                  type="email"
                  name="email"
                  required
                  onChange={() => setSent(false)}
                />
              </label>
              <button
                type="button"
                disabled={busy}
                className="text-sm font-semibold text-blue-700"
                onClick={(e) => run("send", e.currentTarget.form!)}
              >
                {sent ? "Resend code" : "Send verification code"}
              </button>
              {sent && (
                <label className="grid gap-1">
                  Enter the code sent to your email within 10 minutes
                  <input
                    required
                    name="code"
                    pattern="[0-9]{6}"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                  />
                </label>
              )}
              <label className="flex items-start gap-2">
                <input type="checkbox" required name="consent" />I confirm my
                details are accurate and agree to their use for employment and
                payroll.
              </label>
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              <button
                className="w-full rounded-lg bg-blue-700 p-3 font-medium text-white disabled:opacity-50"
                disabled={!sent || busy}
              >
                {busy ? "Please wait…" : "Submit for review"}
              </button>
            </section>
          </form>
        )}
      </div>
    </main>
  );
}
