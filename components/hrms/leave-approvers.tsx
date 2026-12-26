"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { X } from "@/components/shared/fa-icons";

type Person = { id: string; name: string; code: string; department_id: string | null };
type Data = { ready: boolean; departments: { id: string; name: string }[]; people: Person[]; approvers: Record<string, string[]> };

/** The CEO chooses who else may approve leave, per department, when the CEOs are away. */
export function LeaveApprovers() {
  const [data, setData] = useState<Data | null>(null);
  const [map, setMap] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    fetch("/api/hrms/settings/approvers").then(async (r) => {
      const j = await r.json();
      if (!r.ok) { toast.error(j.error ?? "Could not load leave approvers"); return; }
      setData(j); setMap(j.approvers ?? {});
    });
  }, []);

  function set(key: string, ids: string[]) { setMap((m) => ({ ...m, [key]: ids })); setDirty(true); }

  async function save() {
    setSaving(true);
    const res = await fetch("/api/hrms/settings/approvers", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approvers: map }) });
    const j = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { toast.error(j.error ?? "Could not save"); return; }
    setMap(j.approvers); setDirty(false);
    toast.success("Leave approvers saved");
  }

  const rows = [{ id: "all", name: "Every department" }, ...(data?.departments ?? [])];
  return (
    <section>
      <h2 className="text-sm font-semibold">Leave approvers</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        The CEOs always get every leave request. Add people who may also approve when you are away. Both get the request and whoever acts first decides.
        Staff don&apos;t see who approves. Nobody approves their own leave.
      </p>
      {data && !data.ready && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Run RUN-ME-80-leave-approvers.sql in Supabase before saving.</p>
      )}
      <div className="mt-3 divide-y rounded-xl border bg-card">
        {!data ? <p className="p-4 text-sm text-muted-foreground">Loading…</p> : rows.map((r) => {
          const ids = map[r.id] ?? [];
          const options = data.people
            .filter((p) => !ids.includes(p.id))
            .sort((a, b) => Number(b.department_id === r.id) - Number(a.department_id === r.id));
          return (
            <div key={r.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
              <div className="w-48 shrink-0">
                <p className="text-sm font-medium">{r.name}</p>
                {r.id === "all" && <p className="text-xs text-muted-foreground">Can approve anyone</p>}
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {ids.map((id) => {
                  const p = data.people.find((x) => x.id === id);
                  return (
                    <span key={id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                      {p ? `${p.name} (${p.code})` : "Former employee"}
                      <button type="button" aria-label="Remove" onClick={() => set(r.id, ids.filter((x) => x !== id))} className="rounded-full hover:bg-primary/20"><X className="h-3 w-3" /></button>
                    </span>
                  );
                })}
                <select aria-label={`Add an approver for ${r.name}`} value="" className="h-8 rounded-md border bg-background px-2 text-xs"
                  onChange={(e) => e.target.value && set(r.id, [...ids, e.target.value])}>
                  <option value="">{ids.length ? "Add another" : "CEOs only. Add a person"}</option>
                  {options.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </select>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" onClick={save} disabled={!dirty || saving || !data?.ready}>{saving ? "Saving…" : "Save approvers"}</Button>
      </div>
    </section>
  );
}
