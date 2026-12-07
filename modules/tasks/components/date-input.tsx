"use client";

import { useEffect, useRef, useState } from "react";

const valid = (v: string) => v >= "2000-01-01" && v <= "2100-12-31";

/**
 * Date field that only reports finished dates. A day picked in the calendar counts at once.
 * While typing, the browser sends a half-finished date after every digit (month 1, then 12;
 * year 0002, then 2026), so a typed date counts when leaving the field or pressing Enter.
 */
export function DateInput({ value, onCommit, className, min, label }: {
  value: string | null | undefined; onCommit: (v: string | null) => void; className?: string; min?: string; label: string;
}) {
  const saved = value ?? "";
  const [draft, setDraft] = useState(saved);
  const typing = useRef(false);
  useEffect(() => { setDraft(saved); }, [saved]);

  function finish(el: HTMLInputElement) {
    typing.current = false;
    const v = el.value;
    if (v === saved && !el.validity.badInput) return;
    if (valid(v)) onCommit(v);
    else if (!v && !el.validity.badInput) onCommit(null);
    else { setDraft(saved); el.value = saved; } // half typed: back to the saved date
  }

  return (
    <input type="date" aria-label={label} value={draft} min={min || undefined} max="2100-12-31" className={className}
      onPointerDown={() => { typing.current = false; }}
      onKeyDown={(e) => { if (e.key === "Enter") finish(e.currentTarget); else if (e.key !== "Tab") typing.current = true; }}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        if (!typing.current && v !== saved && valid(v)) onCommit(v);
      }}
      onBlur={(e) => finish(e.currentTarget)} />
  );
}
