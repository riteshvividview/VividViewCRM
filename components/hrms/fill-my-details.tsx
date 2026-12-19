"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const FIELDS = [
  { name: "pan_number", label: "PAN", hint: "ABCDE1234F" },
  { name: "uan_number", label: "UAN (only if you have one)", hint: "12 digits" },
  { name: "bank_name", label: "Bank name", hint: "" },
  { name: "bank_ifsc", label: "IFSC code", hint: "ABCD0123456" },
  { name: "bank_account_number", label: "Account number", hint: "" },
];

/** On your own profile: add the salary details that are still missing. Saved ones can only be changed by HR. */
export function FillMyDetails({ id, employee, onSaved }: { id: string; employee: Record<string, unknown>; onSaved: () => void }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const missing = FIELDS.filter((f) => !employee[f.name]);
  if (!missing.some((f) => f.name !== "uan_number")) return null; // a UAN is optional: no reminder for it alone

  async function save() {
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim()));
    if (!Object.keys(body).length) { toast.error("Fill in at least one detail"); return; }
    setBusy(true);
    const res = await fetch(`/api/hrms/employees/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(j.error ?? "Could not save"); return; }
    toast.success("Details saved");
    setForm({});
    onSaved();
  }

  return (
    <section className="rounded-xl border bg-card p-5">
      <h3 className="text-sm font-semibold">Add your salary details</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">These are missing. Check them well: after saving, only HR can change them. Only you, HR and the CEO can see them.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {missing.map((f) => (
          <div key={f.name} className="space-y-1.5">
            <Label htmlFor={f.name}>{f.label}</Label>
            <Input id={f.name} autoComplete="off" placeholder={f.hint} value={form[f.name] ?? ""} onChange={(e) => setForm((s) => ({ ...s, [f.name]: e.target.value }))} />
          </div>
        ))}
      </div>
      <Button size="sm" className="mt-4" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save details"}</Button>
    </section>
  );
}
