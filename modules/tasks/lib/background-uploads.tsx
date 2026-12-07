"use client";

import { toast } from "sonner";
import type { TaskFileKind } from "../types";
import { addTaskLink, uploadTaskFile } from "./upload";

export type UploadJob = { kind: TaskFileKind } & ({ file: File; url?: undefined } | { url: string; file?: undefined });

/** Files sent at the same time, over all tasks together. */
const PARALLEL = 4;
let running = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(run: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((next) => waiting.push(next));
  else running++;
  try { return await run(); } finally {
    // Hand the slot straight to the next in line, or free it.
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}

// Leaving the page would stop the uploads, so the browser asks first.
let batches = 0;
const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
/** True while files are still going up (a page reload would lose them). */
export const isUploading = () => batches > 0;

/** Resolves once the connection is back, after a short pause. */
async function connectionBack(): Promise<void> {
  if (!navigator.onLine) await new Promise<void>((r) => window.addEventListener("online", () => r(), { once: true }));
  await new Promise((r) => setTimeout(r, 2000));
}

/**
 * Adds files and links to a task that was just created, while the user keeps working.
 * It lives outside React, so it carries on when the window closes or another page of the app opens.
 */
export async function uploadInBackground(taskId: string, title: string, jobs: UploadJob[], onDone?: () => void): Promise<void> {
  if (!jobs.length) return;
  if (batches++ === 0) window.addEventListener("beforeunload", warn);

  const id = `upload-${taskId}`;
  const sizes = jobs.map((j) => j.file?.size || 1);
  const total = sizes.reduce((a, b) => a + b, 0);
  const sent = jobs.map(() => 0);
  let finished = 0;
  let shown = "";
  const show = () => {
    const pct = Math.min(100, Math.round((sent.reduce((a, b) => a + b, 0) / total) * 100));
    const key = `${finished}-${pct}`;
    if (key === shown) return;
    shown = key;
    toast.loading(`Uploading ${finished} of ${jobs.length} · ${pct}%`, {
      id, duration: Infinity, dismissible: false, action: undefined,
      description: (
        <div className="w-[260px] max-w-full">
          <p className="truncate">{title}</p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} /></div>
          <p className="mt-1.5 text-[11px]">Keep this tab open until it finishes.</p>
        </div>
      ),
    });
  };
  show();

  const failed: UploadJob[] = [];
  let reason = "";
  await Promise.all(jobs.map((job, i) => withSlot(async () => {
    const send = () => (job.file
      ? uploadTaskFile(taskId, job.file, job.kind, (pct) => { sent[i] = (sizes[i] * pct) / 100; show(); })
      : addTaskLink(taskId, job.url, job.kind));
    try {
      // One automatic second try, for a short connection drop.
      try { await send(); } catch { await connectionBack(); await send(); }
      finished++;
    } catch (e) {
      failed.push(job);
      reason ||= e instanceof Error ? e.message : "";
    }
    sent[i] = sizes[i];
    show();
  })));

  if (--batches === 0) window.removeEventListener("beforeunload", warn);
  onDone?.();

  if (failed.length) {
    toast.error(`${failed.length} of ${jobs.length} could not be uploaded`, {
      id, duration: Infinity, dismissible: true, closeButton: true,
      description: `${title}${reason ? `: ${reason}` : ""}`,
      action: { label: "Try again", onClick: (e) => { e.preventDefault(); void uploadInBackground(taskId, title, failed, onDone); } },
    });
  } else {
    toast.success(jobs.length === 1 ? "File added" : `${jobs.length} files added`, { id, duration: 4000, dismissible: true, description: title, action: undefined });
  }
}
