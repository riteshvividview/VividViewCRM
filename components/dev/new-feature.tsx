"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBullhorn, faCheck, faClock, faEye, faFilm, faLocationDot, faSpinner, faTrashCan, faXmark } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AnnouncementPopup } from "@/components/layout/whats-new";
import { formatFileSize, putWithProgress } from "@/modules/tasks/lib/upload";
import { cn } from "@/lib/utils";

interface Person { id: string; name: string; disabled: boolean }
interface Item {
  id: string; title: string; body: string; place: string | null; audience: "all" | "some"; team_ids: string[];
  video: { name: string | null; size: number | null } | null; created_at: string;
  people: string[]; seen: { user_id: string; at: string }[];
}
interface Data { teams: { id: string; name: string }[]; announcements: Item[] }

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function post(body: Record<string, unknown>) {
  const r = await fetch("/api/dev/announcements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong");
  return j;
}

/** Some phone videos (HEVC) don't play in every browser; find out before everyone gets a black screen. */
const plays = (url: string) => new Promise<boolean>((resolve) => {
  const v = document.createElement("video");
  const t = setTimeout(() => resolve(false), 15000);
  const done = (ok: boolean) => { clearTimeout(t); resolve(ok); };
  v.onloadeddata = () => done(v.videoWidth > 0);
  v.onerror = () => done(false);
  v.preload = "auto"; v.muted = true; v.src = url;
});

/** Developer console tab: announce a new feature and see who has clicked "Got it". */
export function NewFeature({ people }: { people: Person[] }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const r = await fetch("/api/dev/announcements");
      const j = await r.json();
      if (mine !== latest.current) return;
      if (r.ok) { setData(j); setError(null); } else setError(j.error ?? "Could not load");
    } catch { if (mine === latest.current) setError("Could not load. Check your connection."); }
  }, []);
  // "Got it" clicks arrive live.
  useEffect(() => {
    load();
    window.addEventListener("vv:announce", load);
    return () => window.removeEventListener("vv:announce", load);
  }, [load]);

  if (error && !data) return <p className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">{error}</p>;
  if (!data) return <div className="py-20 text-center text-muted-foreground"><FontAwesomeIcon icon={faSpinner} spin className="h-5 w-5" /></div>;
  return (
    <div className="flex flex-col gap-5">
      <Compose people={people.filter((p) => !p.disabled)} teams={data.teams} onDone={load} />
      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Published</h2>
        {data.announcements.length === 0 && <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">Nothing announced yet.</p>}
        {data.announcements.map((a) => <Published key={a.id} item={a} people={people} teams={data.teams} onDone={load} />)}
      </div>
    </div>
  );
}

function Compose({ people, teams, onDone }: { people: Person[]; teams: Data["teams"]; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [place, setPlace] = useState("");
  const [video, setVideo] = useState<{ file: File; url: string } | null>(null);
  const [audience, setAudience] = useState<"all" | "some">("all");
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const url = video?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const ready = !!title.trim() && (audience === "all" || teamIds.length + userIds.length > 0);
  const flip = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function pick(file: File) {
    if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) { toast.error("Choose an MP4, WEBM or MOV video"); return; }
    const u = URL.createObjectURL(file);
    setBusy("Checking the video");
    const ok = await plays(u);
    setBusy(null);
    if (!ok) { URL.revokeObjectURL(u); toast.error("This video can't play in the browser. Save it as a normal MP4 (H.264) and try again."); return; }
    setVideo({ file, url: u });
  }
  async function publish() {
    if (!window.confirm(`Publish "${title.trim()}"? It opens on the screen of ${audience === "all" ? "everyone" : "the chosen people"} right away.`)) return;
    try {
      let video_path: string | null = null;
      if (video) {
        setBusy("Uploading the video 0%");
        const p = await post({ action: "presign", file_name: video.file.name, mime: video.file.type, size: video.file.size });
        await putWithProgress(p.upload_url, video.file, (n) => setBusy(`Uploading the video ${n}%`));
        video_path = p.path;
      }
      setBusy("Publishing");
      await post({ action: "create", title, body, place, audience, team_ids: teamIds, user_ids: userIds, video_path, video_name: video?.file.name });
      toast.success("Published");
      setTitle(""); setBody(""); setPlace(""); setVideo(null); setAudience("all"); setTeamIds([]); setUserIds([]);
      onDone();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(null); }
  }

  return (
    <div className="grid gap-4 rounded-lg border bg-card p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><FontAwesomeIcon icon={faBullhorn} className="h-3.5 w-3.5 text-primary" />Announce a new feature</h2>
      <label className="grid gap-1.5 text-sm">Title
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Brand Assets is here" />
      </label>
      <label className="grid gap-1.5 text-sm">What&apos;s new
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={4000} placeholder="Each brand now has a place for its logo, colours and files." />
      </label>
      <label className="grid gap-1.5 text-sm">Where to find it
        <Input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} placeholder="Brands, open a brand, then Brand Assets" />
      </label>
      <div className="grid gap-1.5 text-sm">
        <span>Video (optional)</span>
        {video ? (
          <div className="flex items-center gap-2.5 rounded-md border px-3 py-2">
            <FontAwesomeIcon icon={faFilm} className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{video.file.name}</span>
            <span className="text-xs text-muted-foreground">{formatFileSize(video.file.size)}</span>
            <button type="button" onClick={() => setVideo(null)} disabled={!!busy} aria-label="Remove video" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><FontAwesomeIcon icon={faXmark} className="h-3.5 w-3.5" /></button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" className="h-9 justify-self-start" disabled={!!busy} onClick={() => input.current?.click()}><FontAwesomeIcon icon={faFilm} className="mr-1.5 h-3.5 w-3.5" />Choose a video</Button>
        )}
        <input ref={input} type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" data-video onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pick(f); }} />
      </div>
      <div className="grid gap-2 text-sm">
        <span>Who sees it</span>
        <div className="flex gap-1.5">
          <Button type="button" size="sm" className="h-8" variant={audience === "all" ? "default" : "outline"} onClick={() => setAudience("all")}>Everyone</Button>
          <Button type="button" size="sm" className="h-8" variant={audience === "some" ? "default" : "outline"} onClick={() => setAudience("some")}>Some teams or people</Button>
        </div>
        {audience === "some" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList label="Teams" items={teams} picked={teamIds} onFlip={(id) => flip(teamIds, setTeamIds, id)} />
            <PickList label="People" items={people} picked={userIds} onFlip={(id) => flip(userIds, setUserIds, id)} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {busy && <span className="mr-auto text-sm text-muted-foreground"><FontAwesomeIcon icon={faSpinner} spin className="mr-2 h-3.5 w-3.5" />{busy}</span>}
        <Button variant="outline" disabled={!title.trim() || !!busy} onClick={() => setPreview(true)}><FontAwesomeIcon icon={faEye} className="mr-1.5 h-3.5 w-3.5" />Preview</Button>
        <Button disabled={!ready || !!busy} onClick={publish}>Publish</Button>
      </div>
      {preview && <AnnouncementPopup title={title.trim()} body={body.trim()} place={place.trim() || null} videoUrl={url ?? null} onGotIt={() => setPreview(false)} />}
    </div>
  );
}

function PickList({ label, items, picked, onFlip }: { label: string; items: { id: string; name: string }[]; picked: string[]; onFlip: (id: string) => void }) {
  return (
    <div className="rounded-md border">
      <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">{label}{picked.length ? ` · ${picked.length} chosen` : ""}</p>
      <div className="max-h-48 overflow-y-auto p-1">
        {items.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">None</p>}
        {items.map((i) => (
          <label key={i.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted">
            <Checkbox checked={picked.includes(i.id)} onCheckedChange={() => onFlip(i.id)} /><span className="truncate">{i.name}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function Published({ item: a, people, teams, onDone }: { item: Item; people: Person[]; teams: Data["teams"]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [watch, setWatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameOf = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const seenIds = new Set(a.seen.map((s) => s.user_id));
  const inAudience = new Set(a.people);
  const seen = a.seen.filter((s) => inAudience.has(s.user_id));
  const waiting = a.people.filter((id) => !seenIds.has(id)).map((id) => nameOf.get(id) ?? "Unknown").sort((x, y) => x.localeCompare(y));
  const teamNames = teams.filter((t) => a.team_ids.includes(t.id)).map((t) => t.name);

  async function remove() {
    if (!window.confirm(`Delete "${a.title}"?${a.video ? " Its video is deleted from storage too." : ""} This can't be undone.`)) return;
    setBusy(true);
    try { await post({ action: "delete", id: a.id }); toast.success("Deleted"); onDone(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium">{a.title}</p>
          <p className="text-xs text-muted-foreground">{when(a.created_at)} · {a.audience === "all" ? "Everyone" : teamNames.length ? `${teamNames.join(", ")} (${a.people.length} people)` : `${a.people.length} chosen people`}{a.video ? ` · Video, ${formatFileSize(a.video.size)}` : ""}</p>
        </div>
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" className="h-7" onClick={() => setWatch(true)}><FontAwesomeIcon icon={faEye} className="mr-1.5 h-3 w-3" />View</Button>
          <Button size="sm" variant="outline" className="h-7 text-red-600 hover:text-red-600" disabled={busy} onClick={remove} aria-label={`Delete ${a.title}`}><FontAwesomeIcon icon={busy ? faSpinner : faTrashCan} spin={busy} className="h-3 w-3" /></Button>
        </div>
      </div>
      {a.body && <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">{a.body}</p>}
      {a.place && <p className="mt-2 text-xs text-muted-foreground"><FontAwesomeIcon icon={faLocationDot} className="mr-1.5 h-3 w-3" />{a.place}</p>}
      <button type="button" onClick={() => setOpen((v) => !v)} className="mt-3 flex w-full items-center gap-3 text-left text-sm" aria-expanded={open}>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${a.people.length ? (seen.length / a.people.length) * 100 : 0}%` }} /></span>
        <span><b>{seen.length}</b> of {a.people.length} clicked Got it</span>
        <span className="text-xs text-primary">{open ? "Hide" : "See who"}</span>
      </button>
      {open && (
        <div className="mt-3 grid gap-4 border-t pt-3 text-sm sm:grid-cols-2">
          <NameList title={`Got it (${seen.length})`} icon={faCheck} tone="text-emerald-600" rows={seen.map((s) => ({ name: nameOf.get(s.user_id) ?? "Unknown", note: when(s.at) }))} empty="Nobody yet" />
          <NameList title={`Not yet (${waiting.length})`} icon={faClock} tone="text-amber-600" rows={waiting.map((name) => ({ name }))} empty="Everyone has seen it" />
        </div>
      )}
      {watch && <AnnouncementPopup title={a.title} body={a.body} place={a.place} videoUrl={a.video ? `/api/announcements/${a.id}/video` : null} onGotIt={() => setWatch(false)} />}
    </div>
  );
}

function NameList({ title, icon, tone, rows, empty }: { title: string; icon: typeof faCheck; tone: string; rows: { name: string; note?: string }[]; empty: string }) {
  return (
    <div>
      <p className={cn("mb-1.5 text-xs font-semibold", tone)}><FontAwesomeIcon icon={icon} className="mr-1.5 h-3 w-3" />{title}</p>
      {rows.length === 0 && <p className="text-xs text-muted-foreground">{empty}</p>}
      <ul className="grid gap-1">
        {rows.map((r, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate">{r.name}</span>{r.note && <span className="shrink-0 text-xs text-muted-foreground">{r.note}</span>}</li>)}
      </ul>
    </div>
  );
}
