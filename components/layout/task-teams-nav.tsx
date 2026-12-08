"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Plus } from "@/components/shared/fa-icons";
import { LISTS_EVENT, currentLists, type SharedLists } from "@/modules/tasks/lib/shared-lists";
import { cn } from "@/lib/utils";

interface TeamLink { id: string; name: string; color: string | null; member_ids: string[] }

/**
 * "Teams" list in the main sidebar of the Tasks app. The CEO and team leads see
 * every team and can add one; everyone else sees the teams they belong to.
 */
export function TaskTeamsNav({ collapsed }: { collapsed: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [teams, setTeams] = useState<TeamLink[]>(() => (currentLists().teams ?? []) as TeamLink[]);
  const [canManage, setCanManage] = useState(() => !!currentLists().can_manage_teams);
  const [open, setOpen] = useState(true);

  // The Tasks app shares its team list (kept live); fetch only if it never arrives.
  useEffect(() => {
    let heard = !!currentLists().teams;
    const on = (e: Event) => {
      const l = (e as CustomEvent<SharedLists>).detail;
      if (l.teams) { heard = true; setTeams(l.teams as TeamLink[]); setCanManage(!!l.can_manage_teams); }
    };
    window.addEventListener(LISTS_EVENT, on);
    const t = setTimeout(() => {
      if (!heard) fetch("/api/tasks/teams").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { setTeams(j.teams ?? []); setCanManage(!!j.can_manage); } }).catch(() => {});
    }, 15000);
    return () => { clearTimeout(t); window.removeEventListener(LISTS_EVENT, on); };
  }, []);

  // People without a team don't see the block at all.
  if (collapsed || (!teams.length && !canManage)) return null;
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between px-3 py-1">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 hover:text-foreground">
          <ChevronDown className={cn("h-3 w-3 transition-transform", !open && "-rotate-90")} />Teams
        </button>
        {canManage && <Link href="/dashboard/actions/teams?new=1" title="New team" className="text-muted-foreground/70 hover:text-foreground"><Plus className="h-3.5 w-3.5" /></Link>}
      </div>
      {open && (
        <div className="space-y-0.5">
          {teams.map((t) => {
            const active = pathname === `/dashboard/actions/teams/${t.id}`;
            // The page is fetched ahead on hover, not for every link at once: there can be dozens.
            return (
              <Link key={t.id} href={`/dashboard/actions/teams/${t.id}`} prefetch={false} onMouseEnter={() => router.prefetch(`/dashboard/actions/teams/${t.id}`)}
                className={cn("flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm transition-colors",
                  active ? "bg-slate-100 font-medium text-foreground dark:bg-slate-800" : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800")}>
                <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: t.color ?? "#6366f1" }} />
                <span className="flex-1 truncate">{t.name}</span>
                <span className="text-[11px] text-muted-foreground">{t.member_ids.length}</span>
              </Link>
            );
          })}
          {teams.length === 0 && <p className="px-3 py-1 text-xs text-muted-foreground">No teams yet</p>}
        </div>
      )}
    </div>
  );
}
