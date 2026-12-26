"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SORT_OPTIONS, type SortKey } from "@/lib/sort-people";

/** Sort picker for staff lists. Pass `keys` to offer only some options (e.g. no joining date). */
export function SortSelect({ value, onChange, keys, className }: { value: SortKey; onChange: (v: SortKey) => void; keys?: SortKey[]; className?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as SortKey)}>
      <SelectTrigger className={className ?? "w-[180px] h-10"} aria-label="Sort"><SelectValue placeholder="Sort" /></SelectTrigger>
      <SelectContent>
        {SORT_OPTIONS.filter((o) => !keys || keys.includes(o.value)).map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
