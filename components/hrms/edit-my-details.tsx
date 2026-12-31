"use client";
// On your own HR profile: change your personal details (PAN, Aadhaar, email, addresses...) at any time.
import { useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type F = { name: string; label: string; type?: "text" | "email" | "tel" | "date" | "textarea" | "select"; hint?: string; options?: string[]; wide?: boolean };
const SECTIONS: { title: string; fields: F[] }[] = [
  { title: "ID numbers", fields: [
    { name: "pan_number", label: "PAN", hint: "ABCPE1234F" },
    { name: "aadhaar_number", label: "Aadhaar", hint: "12 digits" },
    { name: "uan_number", label: "UAN (only if you have one)", hint: "12 digits" },
  ] },
  { title: "Contact", fields: [
    { name: "personal_email", label: "Personal email", type: "email", hint: "Not your ViVi login email" },
    { name: "phone", label: "Phone", type: "tel" },
    { name: "current_address", label: "Current address", type: "textarea", wide: true },
    { name: "permanent_address", label: "Permanent address", type: "textarea", wide: true },
  ] },
  { title: "About you", fields: [
    { name: "date_of_birth", label: "Date of birth", type: "date" },
    { name: "blood_group", label: "Blood group", type: "select", options: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] },
    { name: "marital_status", label: "Marital status", type: "select", options: ["single", "married", "divorced", "widowed"] },
  ] },
  { title: "Emergency contact", fields: [
    { name: "emergency_contact_name", label: "Name" },
    { name: "emergency_contact_phone", label: "Phone", type: "tel" },
    { name: "emergency_contact_relation", label: "Relation", hint: "Father, mother, spouse..." },
  ] },
];
const ALL = SECTIONS.flatMap((s) => s.fields);
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

export function EditMyDetails({ id, employee, onSaved }: { id: string; employee: Record<string, unknown>; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  function start() {
    setForm(Object.fromEntries(ALL.map((f) => [f.name, String(employee[f.name] ?? "")])));
    setOpen(true);
  }
  async function save() {
    // Only what changed is sent.
    const body = Object.fromEntries(ALL.filter((f) => (form[f.name] ?? "") !== String(employee[f.name] ?? "")).map((f) => [f.name, form[f.name].trim()]));
    if (!Object.keys(body).length) { setOpen(false); return; }
    setBusy(true);
    const res = await fetch(`/api/hrms/employees/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(j.error ?? "Could not save"); return; }
    toast.success("Your details are saved");
    setOpen(false);
    onSaved();
  }
  const field = (f: F) => {
    const v = form[f.name] ?? "";
    const set = (x: string) => setForm((s) => ({ ...s, [f.name]: x }));
    if (f.type === "textarea") return <textarea id={f.name} rows={2} className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={v} onChange={(e) => set(e.target.value)} />;
    if (f.type === "select") return (
      <select id={f.name} className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={v} onChange={(e) => set(e.target.value)}>
        <option value="">—</option>
        {f.options!.map((o) => <option key={o} value={o}>{cap(o)}</option>)}
      </select>
    );
    return <Input id={f.name} type={f.type ?? "text"} autoComplete="off" placeholder={f.hint} value={v} onChange={(e) => set(e.target.value)} />;
  };

  return (
    <>
      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={start}><Pencil className="mr-1 h-3 w-3" />Edit my details</Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Edit my details</DialogTitle></DialogHeader>
          <div className="space-y-5">
            {SECTIONS.map((s) => (
              <section key={s.title}>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.title}</h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  {s.fields.map((f) => (
                    <div key={f.name} className={f.wide ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
                      <Label htmlFor={f.name}>{f.label}</Label>
                      {field(f)}
                    </div>
                  ))}
                </div>
              </section>
            ))}
            <p className="text-xs text-muted-foreground">Only you, HR and the CEO can see these. HR is told when your PAN, Aadhaar or UAN changes. Bank details are changed by HR.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
