"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faDownload, faEye, faFolderOpen, faImage, faPalette, faPlus, faSpinner, faTrashCan, faUpload, faXmark } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dateLocale } from "@/lib/user-prefs";
import { formatFileSize, putWithProgress } from "../lib/upload";
import { DropZone, fileIcon } from "./task-files";

interface Asset {
  id: string; file_name: string; size_bytes: number | null; mime_type: string | null; created_at: string;
  url: string | null; download_url: string | null; by: string | null; can_delete: boolean;
}
interface Color { id: string; hex: string; name: string | null }
interface Data { logo: Asset | null; files: Asset[]; colors: Color[]; can_add: boolean; can_manage: boolean }

/** Compact buttons (the app's usual 44px minimum is too big here). */
const small = "h-7 min-h-0 gap-1.5 px-2.5 text-xs [&_svg]:size-3";
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ");
/** Files the browser can show itself; the rest are downloaded. */
const viewable = (a: Asset) => /^(image\/(png|jpe?g|webp|gif|svg\+xml|avif|bmp)|application\/pdf|video\/(mp4|webm|quicktime))$/.test(a.mime_type ?? "");

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success(`Copied ${text}`); }
  catch { toast.error("Could not copy"); }
}

/** A brand's logo, colour palette and files (brand book, letterhead, PDFs). Updates live for everyone. */
export function BrandAssets({ projectId, brandName }: { projectId: string; brandName: string }) {
  const api = `/api/tasks/projects/${projectId}/assets`;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Asset | null>(null);
  const [upload, setUpload] = useState<{ label: string; pct: number } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const r = await fetch(api);
      const j = await r.json();
      if (mine !== latest.current) return;
      if (!r.ok) { setError(j.error ?? "Could not load Brand Assets"); return; }
      setError(null);
      setData(j);
    } catch { if (mine === latest.current) setError("Could not load Brand Assets. Check your connection."); }
  }, [api]);

  useEffect(() => {
    load();
    const changed = (e: Event) => { if ((e as CustomEvent<{ project_id?: string }>).detail?.project_id === projectId) load(); };
    // After a lost connection everything is re-read, as pings were missed.
    const synced = (e: Event) => { if ((e as CustomEvent<{ full?: boolean }>).detail?.full) load(); };
    // Download links last an hour, so they are renewed when the tab has been open for a while.
    const renew = setInterval(load, 50 * 60 * 1000);
    window.addEventListener("tasks:assets", changed);
    window.addEventListener("tasks:sync", synced);
    return () => { clearInterval(renew); window.removeEventListener("tasks:assets", changed); window.removeEventListener("tasks:sync", synced); };
  }, [load, projectId]);

  async function call(method: "POST" | "DELETE", body?: unknown, query = "") {
    const r = await fetch(api + query, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? "Something went wrong");
    return j;
  }
  async function send(file: File, kind: "file" | "logo", onPct?: (n: number) => void) {
    const meta = { kind, file_name: file.name, size: file.size, mime: file.type || "application/octet-stream" };
    const { path, upload_url } = await call("POST", { action: "presign", ...meta });
    await putWithProgress(upload_url, file, onPct);
    await call("POST", { action: "confirm", path, ...meta });
  }

  async function addFiles(files: File[]) {
    let ok = 0;
    for (const [i, f] of files.entries()) {
      const label = files.length > 1 ? `Uploading ${i + 1} of ${files.length}: ${f.name}` : `Uploading ${f.name}`;
      setUpload({ label, pct: 0 });
      try { await send(f, "file", (pct) => setUpload({ label, pct })); ok++; }
      catch (e) { toast.error(`${f.name}: ${(e as Error).message}`); }
    }
    setUpload(null);
    if (ok) { toast.success(ok === 1 ? "File added" : `${ok} files added`); load(); }
  }
  async function setLogo(f: File) {
    if (data?.logo && !window.confirm("Replace the current logo? The old one is deleted.")) return;
    setLogoBusy(true);
    try { await send(f, "logo"); toast.success("Logo saved"); await load(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setLogoBusy(false); }
  }
  async function remove(query: string, ask: string) {
    if (!window.confirm(ask)) return;
    try { await call("DELETE", undefined, query); load(); }
    catch (e) { toast.error((e as Error).message); load(); }
  }

  if (error && !data) return <p className="py-16 text-center text-sm text-muted-foreground">{error}</p>;
  if (!data) return <div className="flex justify-center py-24"><FontAwesomeIcon icon={faSpinner} spin className="text-muted-foreground" /></div>;

  const { logo, files, colors, can_add, can_manage } = data;
  return (
    <div className="grid max-w-5xl grid-cols-1 gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Logo */}
        <section className="rounded-xl border bg-card p-4">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><FontAwesomeIcon icon={faImage} className="h-3.5 w-3.5 text-muted-foreground" />Logo</h3>
          <div className="flex h-36 items-center justify-center overflow-hidden rounded-lg border bg-white p-3">
            {logo?.url
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={logo.url} alt={`${brandName} logo`} className="max-h-full max-w-full object-contain" />
              : can_add
                ? <button type="button" disabled={logoBusy} onClick={() => logoInput.current?.click()} aria-label="Choose a logo"
                    className="-m-3 flex h-36 flex-1 flex-col items-center justify-center gap-2 text-sm text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-800">
                    <FontAwesomeIcon icon={logoBusy ? faSpinner : faImage} spin={logoBusy} className="h-5 w-5" />{logoBusy ? "Uploading" : "No logo yet"}
                  </button>
                : <span className="text-sm text-neutral-500">No logo yet</span>}
          </div>
          {logo && <p className="mt-2 truncate text-xs text-muted-foreground" title={logo.file_name}>{logo.file_name} · {formatFileSize(logo.size_bytes)}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {logo?.download_url && <Button asChild size="sm" className={small}><a href={logo.download_url}><FontAwesomeIcon icon={faDownload} />Download</a></Button>}
            {can_add && (!logo || can_manage) && (
              <Button size="sm" variant={logo ? "outline" : "default"} className={small} disabled={logoBusy} onClick={() => logoInput.current?.click()}>
                <FontAwesomeIcon icon={logoBusy ? faSpinner : faUpload} spin={logoBusy} />{logo ? "Replace" : "Upload logo"}
              </Button>
            )}
            {logo?.can_delete && (
              <Button size="sm" variant="outline" className={`${small} text-red-600 hover:text-red-600`} aria-label="Delete logo" onClick={() => remove(`?asset=${logo.id}`, "Delete the logo?")}>
                <FontAwesomeIcon icon={faTrashCan} className="h-3 w-3" />
              </Button>
            )}
          </div>
          <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="hidden" data-logo
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setLogo(f); }} />
        </section>

        {/* Colours */}
        <section className="rounded-xl border bg-card p-4">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <FontAwesomeIcon icon={faPalette} className="h-3.5 w-3.5 text-muted-foreground" />Colour palette
            {colors.length > 0 && <span className="text-xs font-normal text-muted-foreground">Click a code to copy it</span>}
          </h3>
          {colors.length === 0 && <p className="mb-3 text-sm text-muted-foreground">No colours yet.</p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {colors.map((c) => (
              <div key={c.id} className="relative overflow-hidden rounded-lg border">
                <button type="button" onClick={() => copy(c.hex)} className="block h-16 w-full" style={{ backgroundColor: c.hex }} aria-label={`Copy ${c.hex}`} title={`Copy ${c.hex}`} />
                <div className="px-2.5 py-2">
                  {c.name && <p className="truncate text-xs font-medium" title={c.name}>{c.name}</p>}
                  <button type="button" onClick={() => copy(c.hex)} className="block min-h-0 font-mono text-xs hover:text-primary">{c.hex}</button>
                  <button type="button" onClick={() => copy(`rgb(${rgb(c.hex)})`)} className="block min-h-0 font-mono text-[11px] text-muted-foreground hover:text-primary">RGB {rgb(c.hex)}</button>
                </div>
                {can_add && (
                  <button type="button" title="Remove" onClick={() => remove(`?color=${c.id}`, `Remove ${c.name || c.hex} from the palette?`)} aria-label={`Remove ${c.hex}`}
                    className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm transition-colors hover:text-red-600">
                    <FontAwesomeIcon icon={faXmark} className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {can_add && <AddColor onAdd={async (hex, name) => {
            try { await call("POST", { action: "color", hex, name }); load(); return true; }
            catch (e) { toast.error((e as Error).message); return false; }
          }} />}
        </section>
      </div>

      {/* Files */}
      <section className="rounded-xl border bg-card p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <FontAwesomeIcon icon={faFolderOpen} className="h-3.5 w-3.5 text-muted-foreground" />Files
          <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">{files.length}</span>
        </h3>
        {can_add && <DropZone onFiles={addFiles} busy={!!upload} progress={upload?.pct} compact label="Drop the brand book, letterhead, PDFs or any files here, or click to upload" />}
        {upload && <p className="mt-1.5 truncate text-xs text-muted-foreground">{upload.label}</p>}
        {files.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No files yet.</p> : (
          <div className="mt-3 overflow-hidden rounded-lg border">
            {files.map((f) => (
              <div key={f.id} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0 hover:bg-muted/40">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-muted text-muted-foreground">
                  {f.mime_type?.startsWith("image/") && viewable(f) && f.url && (f.size_bytes ?? 0) < 8 * 1024 * 1024
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={f.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    : <FontAwesomeIcon icon={fileIcon(f.mime_type)} className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium" title={f.file_name}>{f.file_name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {[formatFileSize(f.size_bytes), f.by, new Date(f.created_at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" })].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {f.url && viewable(f) && <IconButton label={`View ${f.file_name}`} icon={faEye} onClick={() => setPreview(f)} />}
                {f.download_url && <a href={f.download_url} aria-label={`Download ${f.file_name}`} title="Download" className="rounded p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><FontAwesomeIcon icon={faDownload} className="h-3.5 w-3.5" /></a>}
                {f.can_delete && <IconButton label={`Delete ${f.file_name}`} icon={faTrashCan} danger onClick={() => remove(`?asset=${f.id}`, `Delete "${f.file_name}"? This can't be undone.`)} />}
              </div>
            ))}
          </div>
        )}
      </section>

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-4xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle className="truncate pr-8 leading-normal">{preview?.file_name}</DialogTitle></DialogHeader>
          {preview?.url && (preview.mime_type === "application/pdf"
            ? <iframe src={preview.url} title={preview.file_name} className="h-[70vh] w-full rounded border" />
            : preview.mime_type?.startsWith("video/")
              ? <video src={preview.url} controls playsInline className="max-h-[70vh] w-full rounded bg-black" />
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={preview.url} alt={preview.file_name} className="mx-auto max-h-[70vh] max-w-full rounded bg-white object-contain" />)}
          {preview?.download_url && <Button asChild className="justify-self-end"><a href={preview.download_url}><FontAwesomeIcon icon={faDownload} className="mr-1.5 h-3.5 w-3.5" />Download</a></Button>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function IconButton({ label, icon, onClick, danger }: { label: string; icon: typeof faEye; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label.split(" ")[0]} className={`rounded p-2 text-muted-foreground hover:bg-muted ${danger ? "hover:text-red-600" : "hover:text-foreground"}`}>
      <FontAwesomeIcon icon={icon} className="h-3.5 w-3.5" />
    </button>
  );
}

/** Colour picker, code and optional name. */
function AddColor({ onAdd }: { onAdd: (hex: string, name: string) => Promise<boolean> }) {
  const [hex, setHex] = useState("#2563EB");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const full = hex.startsWith("#") ? hex : `#${hex}`;
  const valid = /^#[0-9a-f]{6}$/i.test(full);
  return (
    <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!valid || busy) return;
      setBusy(true);
      if (await onAdd(full, name)) setName("");
      setBusy(false);
    }}>
      <input type="color" value={valid ? full : "#000000"} onChange={(e) => setHex(e.target.value.toUpperCase())} aria-label="Pick a colour" className="h-8 w-10 cursor-pointer rounded-md border bg-background p-1" />
      <Input value={hex} onChange={(e) => setHex(e.target.value.trim().toUpperCase().slice(0, 7))} placeholder="#2563EB" aria-label="Colour code" className="h-8 w-28 font-mono text-xs" />
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Colour name" maxLength={40} className="h-8 w-40 text-xs" />
      <Button type="submit" size="sm" className={`${small} h-8`} disabled={!valid || busy}><FontAwesomeIcon icon={faPlus} />Add colour</Button>
    </form>
  );
}
