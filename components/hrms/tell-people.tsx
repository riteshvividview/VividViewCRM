"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "@/components/shared/fa-icons";
import { Input } from "@/components/ui/input";

type Person = { id: string; name: string; department: string | null; same_team: boolean };

/** Pick colleagues to tell about a leave. They get a heads-up only; it doesn't change who approves. */
export function TellPeople({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    fetch("/api/hrms/leaves/colleagues").then((r) => (r.ok ? r.json() : { people: [] })).then((d) => setPeople(d.people ?? [])).catch(() => {});
  }, []);
  const chosen = value.map((id) => people.find((p) => p.id === id)).filter((p): p is Person => !!p);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return people.filter((p) => !value.includes(p.id) && (p.name.toLowerCase().includes(q) || p.department?.toLowerCase().includes(q))).slice(0, 6);
  }, [people, query, value]);

  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-medium text-foreground">Tell specific people</p>
        <p className="text-xs text-muted-foreground">Optional. They get a notification about your leave.</p>
      </div>
      {chosen.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chosen.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
              {p.name}
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(value.filter((id) => id !== p.id))} className="rounded-full hover:bg-primary/20">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {value.length < 15 && (
        <div className="relative">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a name or team" aria-label="Search colleagues" />
          {matches.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border bg-popover shadow-md">
              {matches.map((p) => (
                <li key={p.id}>
                  <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                    onClick={() => { onChange([...value, p.id]); setQuery(""); }}>
                    <span>{p.name}</span>
                    <span className="text-xs text-muted-foreground">{p.department ?? ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
