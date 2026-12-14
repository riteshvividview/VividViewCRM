"use client";

import { useId, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";
import type { TaskMember } from "../types";
import { matchPeople } from "../lib/people";
import { AssigneeAvatar } from "./assignee-picker";
import { cn } from "@/lib/utils";

/**
 * People with a search box, for picking several. The best match is highlighted while
 * typing and Enter picks it; Enter with nothing typed or highlighted closes the list.
 */
export function PeopleList({ people, selected, onToggle, onDone, meId, heading }: {
  people: TaskMember[]; selected: Set<string>; onToggle: (id: string, on: boolean) => void; onDone: () => void;
  meId?: string | null; heading?: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  // Nobody is highlighted until something is typed, so a second Enter never picks by accident.
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const found = matchPeople(people, query);

  const search = (q: string) => { setQuery(q); setActive(q.trim() ? 0 : -1); listRef.current?.scrollTo(0, 0); };
  const move = (to: number) => {
    const i = Math.max(0, Math.min(found.length - 1, to));
    setActive(i);
    listRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3">
        <FontAwesomeIcon icon={faMagnifyingGlass} className="h-3 w-3 text-muted-foreground" />
        <input
          autoFocus value={query} placeholder="Type to search" role="combobox" aria-expanded aria-controls={listId} aria-label="Search people" autoComplete="off"
          aria-activedescendant={found[active] ? `${listId}-${active}` : undefined}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown") { e.preventDefault(); move(active + 1); }
            else if (e.key === "ArrowUp") { e.preventDefault(); move(active - 1); }
            else if (e.key === "Enter") {
              e.preventDefault();
              const p = found[active];
              if (p) { onToggle(p.id, !selected.has(p.id)); search(""); }
              else if (!query.trim()) onDone();
            }
          }}
          className="h-9 w-full bg-transparent text-[13px] placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
      {heading}
      <div ref={listRef} id={listId} role="listbox" aria-multiselectable className="max-h-64 overflow-y-auto overscroll-contain p-1">
        {found.map((m, i) => (
          <button key={m.id} id={`${listId}-${i}`} type="button" role="option" aria-selected={selected.has(m.id)} data-active={i === active || undefined} tabIndex={-1}
            onMouseMove={() => setActive(i)} onClick={() => onToggle(m.id, !selected.has(m.id))}
            className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px]", i === active && "bg-accent text-accent-foreground")}>
            <AssigneeAvatar member={m} size="xs" />
            <span className="min-w-0 flex-1 truncate">{m.full_name}{m.id === meId ? " (me)" : ""}</span>
            {selected.has(m.id) && <FontAwesomeIcon icon={faCheck} className="h-3 w-3" />}
          </button>
        ))}
      </div>
      {!found.length && <p className="px-3 pb-3 pt-1 text-[13px] text-muted-foreground">{people.length ? "Nobody found" : "Nobody to assign"}</p>}
    </>
  );
}
