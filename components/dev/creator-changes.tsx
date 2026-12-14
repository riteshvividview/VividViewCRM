"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight, faSpinner } from "@fortawesome/free-solid-svg-icons";

interface Change { id: string; task_id: string | null; task_title: string; from_name: string | null; to_name: string; changed_by_name: string; changed_at: string }

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Who changed "Created by" on which task. Shown nowhere else. */
export function CreatorChanges() {
  const [list, setList] = useState<Change[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const load = () => fetch("/api/dev/creator-changes").then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (gone) return;
      if (r.ok) { setList(j.changes); setError(null); } else setError(j.error ?? "Could not load the changes");
    }).catch(() => { if (!gone) setError("Could not load the changes"); });
    load();
    window.addEventListener("tasks:sync", load); // a task changed
    return () => { gone = true; window.removeEventListener("tasks:sync", load); };
  }, []);

  if (error) return <p className="py-16 text-center text-sm text-muted-foreground">{error}</p>;
  if (!list) return <div className="py-20 text-center text-muted-foreground"><FontAwesomeIcon icon={faSpinner} spin className="h-5 w-5" /></div>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">When someone changes &quot;Created by&quot; on a task, it is kept here. Nobody else can see this.</p>
      {list.length === 0 ? <p className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">No changes yet.</p> : (
        <ul className="divide-y rounded-xl border">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                {c.task_id ? <Link href={`/dashboard/actions/tasks?task=${c.task_id}`} className="block truncate font-medium hover:underline">{c.task_title}</Link>
                  : <p className="truncate font-medium">{c.task_title} <span className="font-normal text-muted-foreground">(deleted)</span></p>}
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px]">
                  <span className="text-muted-foreground">{c.from_name ?? "Unknown"}</span>
                  <FontAwesomeIcon icon={faArrowRight} className="h-2.5 w-2.5 text-muted-foreground" />
                  <span>{c.to_name}</span>
                </p>
              </div>
              <p className="text-xs text-muted-foreground">Changed by <span className="font-medium text-foreground">{c.changed_by_name}</span>, {when(c.changed_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
