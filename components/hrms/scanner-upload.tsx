"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nextDay } from "@/lib/hrms/cycle";
import { toast } from "sonner";

interface Result { scans: number; new_scans: number; days: number; skipped_days: number; protected_dates?:string[]; unreadable: number; unknown: { pin: string; scans: number }[] }

/** Adds attendance from the log saved on a USB stick at the scanner. */
export function ScannerUpload({ device, onClose }: { device: { id: string; device_name: string }; onClose: (changed: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [from, setFrom] = useState(() => nextDay(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), -90));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    const form = new FormData();
    form.set("file", file);
    form.set("from", from);
    const res = await fetch(`/api/hrms/attendance/biometric/devices/${device.id}/upload`, { method: "POST", body: form });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(j.error ?? "Could not read the file"); return; }
    setResult(j);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(!!result)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add scans from {device.device_name}</DialogTitle>
          <DialogDescription>
            On the scanner, put in a USB stick and download the attendance data. Then choose that file here (usually attlog.dat). Adding the same file again is safe.
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-3 text-sm">
            <p><strong>{result.scans}</strong> scans read, <strong>{result.new_scans}</strong> of them new. <strong>{result.days}</strong> attendance days saved.</p>
            {result.skipped_days > 0 && <p className="text-muted-foreground">{result.skipped_days} days were left as they are, because of corrections, attendance closure or approved payroll.</p>}
            {!!result.protected_dates?.length&&<p className="text-amber-700">Approved payroll · raw scans retained for {result.protected_dates.join(", ")}</p>}
            {result.unreadable > 0 && <p className="text-muted-foreground">{result.unreadable} lines could not be read.</p>}
            {result.unknown.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <p className="font-medium">These scanner IDs belong to nobody yet</p>
                <p className="mt-1">{result.unknown.map((u) => `${u.pin} (${u.scans} ${u.scans === 1 ? "scan" : "scans"})`).join(", ")}</p>
                <p className="mt-1 text-xs">Open the person in Employees, choose Edit, fill in Scanner ID, then add the file again.</p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="scan-file">Attendance file</Label>
              <Input id="scan-file" type="file" accept=".dat,.txt,.csv,.log" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="scan-from">Use scans from</Label>
              <Input id="scan-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
          </div>
        )}
        <DialogFooter>
          {result ? <Button onClick={() => onClose(true)}>Done</Button> : (
            <>
              <Button variant="outline" onClick={() => onClose(false)} disabled={busy}>Cancel</Button>
              <Button onClick={upload} disabled={busy || !file}>{busy ? "Reading…" : "Add scans"}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
