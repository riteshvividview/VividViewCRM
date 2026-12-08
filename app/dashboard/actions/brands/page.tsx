"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Tag, Loader2 } from "@/components/shared/fa-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/page-header";
import { useTasksContext } from "@/modules/tasks/context/tasks-context";
import { AssigneePicker } from "@/modules/tasks/components/assignee-picker";
import { TASK_COLORS, type TaskMember, type TaskProjectListItem } from "@/modules/tasks/types";
import { FavoriteStar } from "@/modules/tasks/components/favorite-star";
import { useFavoriteBrands } from "@/modules/tasks/lib/favorite-brands";
import { cn } from "@/lib/utils";

export default function ProjectsPage() {
  const { isFavorite } = useFavoriteBrands();
  const router = useRouter();
  const { projects, members, teams, refreshProjects, currentUserId, isLead } = useTasksContext();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(TASK_COLORS[6]);
  const [team, setTeam] = useState<TaskMember[]>([]);
  const [saving, setSaving] = useState(false);

  // Full numbers of every brand, the same for everyone; read again when a task changes.
  const [stats, setStats] = useState<Map<string, TaskProjectListItem>>(new Map());
  useEffect(() => {
    let latest = 0;
    const load = async () => {
      const mine = ++latest;
      try {
        const r = await fetch("/api/tasks/projects?people=1");
        if (!r.ok) return;
        const { projects: list } = (await r.json()) as { projects: TaskProjectListItem[] };
        if (mine === latest) setStats(new Map(list.map((p) => [p.id, p])));
      } catch {}
    };
    load();
    window.addEventListener("tasks:sync", load);
    return () => { latest = -1; window.removeEventListener("tasks:sync", load); };
  }, []);

  // Sidebar "+" links here with ?new=1
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") {
      if (isLead) setOpen(true);
      window.history.replaceState(null, "", "/dashboard/actions/brands");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLead]);

  async function handleCreate() {
    if (!name.trim()) return;
    setSaving(true);
    const res = await fetch("/api/tasks/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: description.trim() || null, color, member_ids: team.map((m) => m.id) }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) { toast.error(json.error ?? "Could not create brand"); return; }
    await refreshProjects();
    setOpen(false);
    setName(""); setDescription(""); setTeam([]);
    router.push(`/dashboard/actions/brands/${json.project.id}`);
  }

  return (
    <div>
      <PageHeader
        title="Brands"
        description={`${projects.length} active brand${projects.length !== 1 ? "s" : ""}`}
        action={isLead ? <Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" />New brand</Button> : undefined}
      />

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed py-16 text-center">
          <Tag className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-medium">No brands yet</p>
          <p className="text-sm text-muted-foreground">{isLead ? "Create a brand to give it its own task board, files and notes." : "A team lead or the CEO can create brands. Tasks are then filed under their brand."}</p>
          {isLead && <Button className="mt-4" size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" />New brand</Button>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {/* My favorites first. */}
          {[...projects].sort((a, b) => Number(isFavorite(b.id)) - Number(isFavorite(a.id))).map((p) => {
            const s = stats.get(p.id);
            const total = s?.task_count ?? p.task_count ?? 0;
            const openCount = s?.open_count ?? p.open_count ?? 0;
            const done = total - openCount;
            const pct = total ? Math.round((done / total) * 100) : 0;
            return (
              <Link key={p.id} href={`/dashboard/actions/brands/${p.id}`}
                className="group rounded-2xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl text-white" style={{ backgroundColor: p.color ?? "#6366f1" }}>
                    <Tag className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-semibold">{p.name}</h3>
                    <p className="text-xs text-muted-foreground">{openCount} open · {done} done</p>
                  </div>
                  <FavoriteStar id={p.id} name={p.name} className="-mr-1 self-start" />
                </div>
                {p.description && <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{p.description}</p>}
                <div className="mt-4 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: p.color ?? "#6366f1" }} />
                  </div>
                  <span className="text-xs text-muted-foreground">{pct}%</span>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">{s ? `${s.people_count ?? 0} ${s.people_count === 1 ? "person" : "people"} working on it` : " "}</p>
              </Link>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>New brand</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <Input placeholder="Brand name" value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && handleCreate()} />
            <Textarea rows={2} placeholder="About this brand (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
            <div className="flex gap-1.5">
              {TASK_COLORS.map((c) => (
                <button key={c} onClick={() => setColor(c)} className={cn("h-6 w-6 rounded-full border-2", color === c ? "border-foreground" : "border-transparent")} style={{ backgroundColor: c }} aria-label={c} />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Members</span>
              <AssigneePicker
                value={team} members={members.filter((m) => m.id !== currentUserId)} teams={teams}
                onAddUsers={(ids) => setTeam((t) => [...t, ...members.filter((m) => ids.includes(m.id) && !t.some((x) => x.id === m.id))])}
                onAddTeam={(tid) => { const tm = teams.find((x) => x.id === tid); if (tm) setTeam((t) => [...t, ...members.filter((m) => !m.disabled && tm.member_ids.includes(m.id) && m.id !== currentUserId && !t.some((x) => x.id === m.id))]); }}
                onRemove={(id) => setTeam((t) => t.filter((m) => m.id !== id))}
              />
            </div>
            <p className="text-xs text-muted-foreground">The brand gets its own board (To do · In progress · Client changes · In review · Done) and a folder for its files.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!name.trim() || saving}>{saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Create brand</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
