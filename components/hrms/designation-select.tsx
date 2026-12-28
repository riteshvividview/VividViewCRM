"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Trash2 } from "@/components/shared/fa-icons";

type Role = { id: string; name: string; people: number };
const ADD = "__add__", MANAGE = "__manage__";
const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring";

/** Pick a role from the saved list, add a new one, or manage the list. */
export function DesignationSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/hrms/designations", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) toast.error(json.error ?? "Could not load roles");
    setRoles(json.items ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function add() {
    setBusy(true);
    try {
      const res = await fetch("/api/hrms/designations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      await load();
      onChange(json.item.name);
      setAdding(false); setName("");
      toast.success(`Role "${json.item.name}" added`);
    } catch (e) { toast.error((e as Error).message || "Could not add the role"); }
    finally { setBusy(false); }
  }

  async function remove(r: Role) {
    if (!r.id) return;
    setBusy(true);
    const res = await fetch("/api/hrms/designations?id=" + r.id, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) { toast.error("Could not remove the role"); return; }
    await load();
  }

  const known = roles.some((r) => r.name.toLowerCase() === value.trim().toLowerCase());

  if (adding) return (
    <div className="flex gap-1.5">
      <Input autoFocus placeholder="New role, e.g. Video Editor" value={name} maxLength={80}
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") setAdding(false); }} />
      <Button size="sm" className="h-9" disabled={busy || name.trim().length < 2} onClick={add}>Add</Button>
      <Button size="sm" variant="ghost" className="h-9" onClick={() => setAdding(false)}>Cancel</Button>
    </div>
  );

  return (
    <>
      <select className={selectClass} value={value}
        onChange={(e) => {
          if (e.target.value === ADD) { setName(""); setAdding(true); return; }
          if (e.target.value === MANAGE) { setManage(true); return; }
          onChange(e.target.value);
        }}>
        <option value="">Choose a role</option>
        {value && !known && <option value={value}>{value}</option>}
        {roles.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
        <option value={ADD}>+ Add a new role…</option>
        <option value={MANAGE}>Manage roles…</option>
      </select>
      <Dialog open={manage} onOpenChange={setManage}>
        <DialogContent className="sm:max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Roles</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">Removing a role takes it off this list. People who already have it keep it.</p>
          <div className="divide-y rounded-md border">
            {roles.map((r) => (
              <div key={r.name} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{r.name} <span className="text-xs text-muted-foreground">· {r.people} {r.people === 1 ? "person" : "people"}</span></span>
                {r.id && r.people === 0 ? (
                  <button className="text-muted-foreground hover:text-red-600 disabled:opacity-50" disabled={busy} onClick={() => remove(r)} aria-label={`Remove ${r.name}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : <span className="text-xs text-muted-foreground">in use</span>}
              </div>
            ))}
            {!roles.length && <p className="px-3 py-4 text-sm text-muted-foreground">No roles yet.</p>}
          </div>
          <Button variant="outline" size="sm" onClick={() => { setManage(false); setName(""); setAdding(true); }}>+ Add a new role</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
