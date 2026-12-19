"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "@/components/shared/fa-icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface DialogPerson { id: string; email: string; full_name: string; google: boolean; disabled: boolean; console_owner?: boolean }

/** Correct someone's name or the email they sign in with. */
export function EditPersonDialog({ person, onClose, onSaved }: { person: DialogPerson | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (person) { setName(person.full_name); setEmail(person.email); } }, [person]);

  const newEmail = email.trim().toLowerCase();
  const emailChanged = !!person && newEmail !== person.email.toLowerCase();
  const nameChanged = !!person && name.trim() !== person.full_name;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!person) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/users/${person.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(nameChanged ? { full_name: name.trim() } : {}), ...(emailChanged ? { email: newEmail } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Could not save"); return; }
      toast.success(emailChanged ? `${name.trim()} now signs in with ${newEmail}` : "Name updated");
      onSaved();
      onClose();
    } catch { toast.error("Could not save"); } finally { setSaving(false); }
  }

  return (
    <Dialog open={!!person} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="w-full sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit name and email</DialogTitle>
          <DialogDescription>Their tasks, chats and HRMS record stay as they are.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ed-name">Full name</Label>
            <Input id="ed-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className="h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ed-email">Sign-in email</Label>
            <Input id="ed-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={person?.console_owner} className="h-11" />
            {person?.console_owner && <p className="text-xs text-muted-foreground">This user manages the developer console, so their email can&apos;t be changed here.</p>}
          </div>
          {emailChanged && (
            <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
              The old email stops working for sign-in. Their password stays the same. If they forgot that too, use &quot;Email a password reset code&quot; afterwards and it goes to the new email.
              {person?.google && " Their old Google sign-in is unlinked. If the new email is a Google account, they can sign in with it straight away."}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving || !name.trim() || (!nameChanged && !emailChanged)} className="gap-2 bg-purple-700 text-white hover:bg-purple-800">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Confirms taking someone out of User Management, and offers deactivating instead. */
export function RemovePersonDialog({ person, onClose, onRemoved, onDeactivate }: {
  person: DialogPerson | null; onClose: () => void; onRemoved: (id: string) => void; onDeactivate: (id: string) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [openTasks, setOpenTasks] = useState(0);
  useEffect(() => {
    setOpenTasks(0);
    if (!person) return;
    let live = true;
    fetch(`/api/users/${person.id}/remove`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j) setOpenTasks(j.open_tasks); }).catch(() => {});
    return () => { live = false; };
  }, [person]);
  const name = person?.full_name || person?.email || "";

  async function remove() {
    if (!person) return;
    setRemoving(true);
    try {
      const res = await fetch(`/api/users/${person.id}/remove`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Could not remove this person"); return; }
      toast.success(`${name} was removed`);
      onRemoved(person.id);
      onClose();
    } catch { toast.error("Could not remove this person"); } finally { setRemoving(false); }
  }

  return (
    <Dialog open={!!person} onOpenChange={(o) => { if (!o && !removing) onClose(); }}>
      <DialogContent className="w-full sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove {name}?</DialogTitle>
          <DialogDescription>They disappear from User Management and can no longer sign in.</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Their tasks, files and chats stay, with their name on them.</li>
          <li>Their HRMS record stays. Manage it from HRMS.</li>
          <li>They leave their teams and projects.</li>
          <li>Adding the same email again later brings back their old work.</li>
        </ul>
        {openTasks > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
            {openTasks === 1 ? "1 unfinished task is" : `${openTasks} unfinished tasks are`} still assigned to them. You may want to hand {openTasks === 1 ? "it" : "them"} to someone else.
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={removing}>Cancel</Button>
          {person && !person.disabled && (
            <Button variant="outline" onClick={() => { onDeactivate(person.id); onClose(); }} disabled={removing}>Deactivate instead</Button>
          )}
          <Button variant="destructive" onClick={remove} disabled={removing}>{removing ? "Removing…" : "Remove"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
