"use client";

import { useId, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";
import { ChevronDown } from "@/components/shared/fa-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TaskProjectListItem } from "../types";
import { initials } from "../lib/bordio";
import { cn } from "@/lib/utils";

const plain = (s: string) => s.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

const NO_BRAND = { id: "", name: "No brand", color: "#94a3b8" };

/** Brand list with a search box: type a few letters, then Enter or click. */
export function BrandPicker({ brands: all, value, onChange, className, allowNone, filter, current }: {
  brands: TaskProjectListItem[]; value: string; onChange: (id: string) => void; className?: string;
  /** Lists "No brand" first. */
  allowNone?: boolean;
  /** For filtering a list: adds "All brands" (value "all") first and "No brand" (value "none") last. */
  filter?: boolean;
  /** Inline look (open task): what to show on the button instead of the field look. */
  current?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const brands: { id: string; name: string; color: string | null }[] =
    filter ? [{ id: "all", name: "All brands", color: "transparent" }, ...all, { ...NO_BRAND, id: "none" }] : allowNone ? [NO_BRAND, ...all] : all;
  const brand = all.find((b) => b.id === value);

  const q = plain(query);
  // Names that start with the typed letters come first.
  const found = q
    ? brands.filter((b) => plain(b.name).includes(q)).sort((a, b) => Number(plain(b.name).startsWith(q)) - Number(plain(a.name).startsWith(q)))
    : brands;

  const change = (o: boolean) => {
    setOpen(o);
    if (o) { setQuery(""); setActive(Math.max(0, brands.findIndex((b) => b.id === value))); }
  };
  const pick = (id: string) => { onChange(id); setOpen(false); };
  const move = (to: number) => {
    const i = Math.max(0, Math.min(found.length - 1, to));
    setActive(i);
    listRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Brand" disabled={!brands.length}
          className={cn("flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-[13px] shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50", className)}>
          <span className="flex min-w-0 items-center gap-2">
            {current ?? (filter && !brand ? <span className="truncate">{value === "none" ? "No brand" : "All brands"}</span> : brand
              ? <><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[9px] font-semibold text-white" style={{ backgroundColor: brand.color ?? "#6366f1" }}>{initials(brand.name)}</span><span className="truncate">{brand.name}</span></>
              : <span className="text-muted-foreground">{brands.length ? "Select a brand" : "No brands yet"}</span>)}
          </span>
          {!current && <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[220px] p-0"
        onOpenAutoFocus={() => requestAnimationFrame(() => listRef.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }))}>
        <div className="flex items-center gap-2 border-b px-3">
          <FontAwesomeIcon icon={faMagnifyingGlass} className="h-3 w-3 text-muted-foreground" />
          <input
            value={query} placeholder="Type to search" role="combobox" aria-expanded aria-controls={listId} aria-label="Search brands" autoComplete="off"
            aria-activedescendant={found[active] ? `${listId}-${active}` : undefined}
            onChange={(e) => { setQuery(e.target.value); setActive(0); listRef.current?.scrollTo(0, 0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); move(active + 1); }
              else if (e.key === "ArrowUp") { e.preventDefault(); move(active - 1); }
              else if (e.key === "Enter") { e.preventDefault(); if (found[active]) pick(found[active].id); }
            }}
            className="h-9 w-full bg-transparent text-[13px] placeholder:text-muted-foreground focus:outline-none"
          />
        </div>
        <div ref={listRef} id={listId} role="listbox" className="max-h-64 overflow-y-auto overscroll-contain p-1">
          {found.map((b, i) => (
            <button key={b.id} id={`${listId}-${i}`} type="button" role="option" aria-selected={i === active} tabIndex={-1}
              onMouseMove={() => setActive(i)} onClick={() => pick(b.id)}
              className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px]", i === active && "bg-accent text-accent-foreground")}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: b.color ?? "#6366f1" }} />
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
              {b.id === value && <FontAwesomeIcon icon={faCheck} className="h-3 w-3" />}
            </button>
          ))}
        </div>
        {!found.length && <p className="px-3 pb-3 pt-1 text-[13px] text-muted-foreground">No brand found</p>}
      </PopoverContent>
    </Popover>
  );
}
