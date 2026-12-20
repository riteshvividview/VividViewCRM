"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

/** A typed link opens directly. Stored receipt files open in a small list. */
export function Receipts({ id, value }: { id: string; value?: string | null }) {
  const [files, setFiles] = useState<{ name: string; url: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!value) return <span className="text-muted-foreground">None</span>;
  if (/^https?:\/\//i.test(value)) return <a href={value} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Open</a>;
  if (!value.startsWith("hr-documents:")) return <span className="text-muted-foreground">{value}</span>;

  async function open() {
    setBusy(true);
    const j = await fetch(`/api/hrms/expenses/${id}/receipts`).then((r) => r.json()).catch(() => ({}));
    setBusy(false);
    if (!j.files?.length) { toast.error(j.error ?? "No receipt files found"); return; }
    setFiles(j.files);
  }

  return (
    <>
      <Button size="sm" variant="outline" disabled={busy} onClick={open}>{busy ? "Opening" : "View"}</Button>
      <Dialog open={!!files} onOpenChange={(o) => !o && setFiles(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Receipts</DialogTitle></DialogHeader>
          <ul className="max-h-80 divide-y overflow-y-auto">
            {files?.map((f) => <li key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer" className="block truncate py-2.5 text-sm text-primary hover:underline">{f.name}</a></li>)}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
