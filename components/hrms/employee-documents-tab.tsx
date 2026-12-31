"use client";

import { DOC_SLOTS } from "@/lib/hrms/intake";
import { useEffect, useState, useCallback, useRef } from "react";
import {
  FileText, Image as ImageIcon, File, Upload, Download, Trash2,
} from "@/components/shared/fa-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import type { UserRole } from "@/types";

interface DocumentEntry {
  id: string;
  document_type: string;
  document_name: string;
  file_path: string;
  file_size: number | null;
  created_at: string;
  /** Uploaded by the person looking: they can remove it. */
  mine?: boolean;
}

/** PAN and Aadhaar, front and back: the same four slots as the onboarding form. */
const ID_SLOTS: readonly string[] = DOC_SLOTS;
const DOCUMENT_TYPES = [
  "Passport", "Resume/CV", "Offer Letter",
  "Education Certificate", "Experience Letter", "Bank Proof", "Other",
];

// No size limit of our own: storage takes what the project allows.
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

function formatBytes(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(d: string) {
  return new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function fileIcon(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return <FileText className="h-4 w-4 text-red-500" />;
  if (["png", "jpg", "jpeg", "webp"].includes(ext ?? "")) return <ImageIcon className="h-4 w-4 text-blue-500" />;
  return <File className="h-4 w-4 text-gray-400" />;
}

export function EmployeeDocumentsTab({
  employeeId,
  workspaceId,
  viewerRole,
}: {
  employeeId: string;
  workspaceId: string;
  viewerRole: UserRole;
}) {
  const isHR = viewerRole === "super_admin" || viewerRole === "hr";
  const base = `/api/hrms/employees/${employeeId}/documents`;

  const [documents, setDocuments] = useState<DocumentEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [docType, setDocType] = useState(DOCUMENT_TYPES[0]);
  const [docName, setDocName] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fromForm, setFromForm] = useState<Record<string, string>>({});

  // Files the person uploaded on the onboarding form (kept with their submission).
  useEffect(() => {
    if (viewerRole !== "super_admin") return;
    let live = true;
    fetch("/api/hrms/intake?employee=" + employeeId, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}) as Promise<{ documents?: Record<string, string> }>)
      .then((row) => { if (live) setFromForm(row.documents || {}); })
      .catch(() => {});
    return () => { live = false; };
  }, [employeeId, viewerRole]);

  async function openFormFile(src: string) {
    if (!src.startsWith("data:")) { window.open(src, "_blank", "noopener,noreferrer"); return; }
    const blob = await (await fetch(src)).blob();
    window.open(URL.createObjectURL(blob), "_blank", "noopener,noreferrer");
  }

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(base, { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) toast.error(j.error ?? "Could not load documents");
    setDocuments((j.documents ?? []) as DocumentEntry[]);
    setLoading(false);
  }, [base]);

  useEffect(() => { load(); }, [load]);

  async function handleFileSelected(file: File, type = docType, name = docName.trim()) {
    const heic = /\.(heic|heif)$/i.test(file.name);
    if (!ALLOWED_TYPES.includes(file.type) && !heic) {
      toast.error("Upload a PDF or a photo (JPEG, PNG, WEBP or HEIC)");
      return;
    }

    setUploading(true);
    const post = async (body: object) => {
      const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Upload failed");
      return j;
    };
    try {
      // A one-time link from the server, then the file goes straight to storage.
      const { path, token } = await post({ action: "start", file_name: file.name });
      const { error: upErr } = await createClient().storage.from("hr-documents").uploadToSignedUrl(path, token, file, { contentType: file.type || (heic ? "image/heic" : undefined) });
      if (upErr) throw new Error(/size|large|exceed/i.test(upErr.message) ? "This file is bigger than storage allows. Try a smaller scan or photo." : upErr.message);
      await post({ action: "finish", path, document_type: type, document_name: name || file.name, file_size: file.size });

      toast.success("Document uploaded");
      setDocName("");
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } catch (e: unknown) {
      toast.error((e as Error).message ?? "Failed to upload document");
    } finally {
      setUploading(false);
    }
  }

  async function handleView(doc: DocumentEntry) {
    // Open the tab first (pop-up blockers), then point it at the file.
    const tab = window.open("about:blank", "_blank");
    const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "view", id: doc.id }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) { tab?.close(); toast.error(j.error ?? "Could not open the file"); return; }
    if (tab) { tab.opener = null; tab.location.href = j.url; } else window.location.href = j.url;
  }

  async function handleDelete(doc: DocumentEntry) {
    if (!confirm(`Delete "${doc.document_name}"?`)) return;
    const r = await fetch(`${base}?doc=${doc.id}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(j.error ?? "Could not delete"); return; }
    toast.success("Document deleted");
    await load();
  }

  const others = documents.filter((d) => !ID_SLOTS.includes(d.document_type));

  if (loading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-16 bg-gray-100 rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* ── Identity documents: same slots as the onboarding form ─────── */}
      <div className="bg-white rounded-xl border border-gray-100 p-5">
        <h3 className="font-semibold text-gray-900 mb-1 flex items-center gap-2">
          <FileText className="h-4 w-4 text-indigo-500" />PAN and Aadhaar
        </h3>
        <p className="text-xs text-gray-400 mb-4">Front and back, as on the onboarding form. A PDF in the front slot can hold both sides.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ID_SLOTS.map((slot) => {
            const doc = documents.find((d) => d.document_type === slot);
            const form = fromForm[slot];
            return (
              <div key={slot} className="rounded-lg border border-dashed border-gray-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900">{slot}</p>
                  {doc ? <span className="text-[11px] text-green-700">Uploaded {fmtDate(doc.created_at)}</span>
                    : form ? <span className="text-[11px] text-blue-700">From onboarding form</span>
                    : <span className="text-[11px] text-gray-400">Missing</span>}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {doc && (
                    <>
                      <Button size="sm" variant="outline" className="h-7" onClick={() => handleView(doc)}><Download className="h-3.5 w-3.5 mr-1" />View</Button>
                      {(isHR || doc.mine) && <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500 hover:text-red-600" aria-label="Delete" onClick={() => handleDelete(doc)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                    </>
                  )}
                  {!doc && form && <Button size="sm" variant="outline" className="h-7" onClick={() => openFormFile(form)}><Download className="h-3.5 w-3.5 mr-1" />View</Button>}
                  {(isHR || !doc || doc.mine) && (
                    <label className="cursor-pointer text-xs font-medium text-indigo-700 hover:underline">
                      {doc || form ? "Replace" : "Upload"}
                      <input type="file" className="hidden" accept={ACCEPT} disabled={uploading} aria-label={`Upload ${slot}`}
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) handleFileSelected(f, slot, slot); }} />
                    </label>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Upload ─────────────────────────────────────────────────────── */}
      {(
        <div className="bg-white rounded-xl border border-gray-100 p-5">
          <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
            <Upload className="h-4 w-4 text-indigo-500" />Upload Document
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Document Type</Label>
              <Select value={docType} onValueChange={setDocType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DOCUMENT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Display Name (optional)</Label>
              <Input placeholder="e.g. Degree certificate" value={docName} onChange={(e) => setDocName(e.target.value)} />
            </div>
          </div>
          <div className="mt-3">
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              disabled={uploading}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileSelected(f); }}
              className="block w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 disabled:opacity-50"
            />
            <p className="text-xs text-gray-400 mt-1">{uploading ? "Uploading…" : "PDF or a photo (JPEG, PNG, WEBP, HEIC). No size limit."}</p>
          </div>
        </div>
      )}

      {/* ── Document list ─────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-100 p-5">
        <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <FileText className="h-4 w-4 text-indigo-500" />Other documents
        </h3>

        {others.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-6">No documents uploaded yet.</p>
        ) : (
          <div className="space-y-2">
            {others.map((doc) => (
              <div key={doc.id} className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-100">
                <div className="flex items-center gap-3 min-w-0">
                  {fileIcon(doc.file_path)}
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate">{doc.document_name}</p>
                    <p className="text-xs text-gray-400">
                      {doc.document_type} · {formatBytes(doc.file_size)} · {fmtDate(doc.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleView(doc)}>
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  {(isHR || doc.mine) && (
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500 hover:text-red-600" aria-label="Delete" onClick={() => handleDelete(doc)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
