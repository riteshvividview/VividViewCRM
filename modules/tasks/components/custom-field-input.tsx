"use client";

import { useEffect, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import type { CustomField, CustomValue } from "../lib/team-fields";
import { cn } from "@/lib/utils";

const NONE = "__none__";

/** The input for one of a team's own fields. Text and numbers are saved when leaving the box. */
export function CustomFieldInput({ field, value, onChange, className, live }: {
  field: CustomField; value: CustomValue | undefined; onChange: (v: CustomValue) => void; className?: string;
  /** Report every keystroke (forms with their own save button). */
  live?: boolean;
}) {
  const [draft, setDraft] = useState(String(value ?? ""));
  useEffect(() => { if (!live) setDraft(String(value ?? "")); }, [value, live]);

  if (field.type === "select" || field.type === "checkbox") {
    const options = field.type === "checkbox" ? ["Yes", "No"] : field.options ?? [];
    const current = field.type === "checkbox" ? (value === true ? "Yes" : value === false ? "No" : "") : String(value ?? "");
    return (
      <Select value={options.includes(current) ? current : NONE} onValueChange={(v) => onChange(v === NONE ? null : field.type === "checkbox" ? v === "Yes" : v)}>
        <SelectTrigger aria-label={field.label} className={cn("text-[13px]", className)}><span className={cn("truncate", !current && "text-muted-foreground")}>{current || "Select"}</span></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>None</SelectItem>
          {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
        </SelectContent>
      </Select>
    );
  }
  if (field.type === "date") {
    return <input type="date" aria-label={field.label} value={String(value ?? "")} onChange={(e) => onChange(e.target.value || null)} className={cn("bg-transparent text-[13px] focus:outline-none", className)} />;
  }
  const parse = (s: string): CustomValue => (!s.trim() ? null : field.type === "number" ? Number(s) : s);
  return (
    <input
      type={field.type === "number" ? "number" : "text"} step="any" aria-label={field.label} maxLength={500} placeholder="Empty" value={draft}
      onChange={(e) => { setDraft(e.target.value); if (live) onChange(parse(e.target.value)); }}
      onBlur={() => { if (live) return; const v = parse(draft.trim()); if (v !== (value ?? null)) onChange(v); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      className={cn("min-w-0 bg-transparent text-[13px] placeholder:font-normal placeholder:text-muted-foreground focus:outline-none", className)}
    />
  );
}

/** The "client changes" number: click, type, Enter. */
export function ChangesInput({ value, onChange, className }: { value: number; onChange: (n: number) => void; className?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  function commit() {
    const n = Math.max(0, Math.min(999, Math.round(Number(draft) || 0)));
    setDraft(String(n));
    if (n !== value) onChange(n);
  }
  return (
    <input type="number" min={0} max={999} aria-label="Client changes" title="How many times the client asked for changes" value={draft}
      onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      className={cn("h-8 w-16 rounded-md bg-transparent px-2 text-[13px] tabular-nums hover:bg-muted focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring", className)} />
  );
}
