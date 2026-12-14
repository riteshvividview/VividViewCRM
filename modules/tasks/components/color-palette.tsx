"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy, faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PaletteColor { id: string; hex: string; name: string | null }

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgba = (hex: string) => `rgba(${channels(hex).join(", ")}, 1)`;
/** Whether black text reads better than white on this colour (WCAG contrast). */
const isLight = (hex: string) => {
  const [r, g, b] = channels(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3;
};

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success(`Copied ${text}`); }
  catch { toast.error("Could not copy"); }
}

/**
 * The brand's colours as stripes side by side (rows on a phone). Pointing at one, tapping it or
 * reaching it with Tab widens it and shows HEX / RGBA to copy. The last stripe adds a colour.
 */
export function ColorPalette({ colors, canEdit, onAdd, onRemove }: {
  colors: PaletteColor[]; canEdit: boolean;
  onAdd: (hex: string, name: string) => Promise<boolean>; onRemove: (c: PaletteColor) => void;
}) {
  const [active, setActive] = useState<string | null>(null);
  if (!colors.length && !canEdit) return <p className="text-sm text-muted-foreground">No colours yet.</p>;
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border sm:h-60 sm:flex-row sm:overflow-x-auto" onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}>
      {colors.map((c) => {
        const on = active === c.id, light = isLight(c.hex);
        const chip = cn("flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors", light ? "bg-black/10 hover:bg-black/20" : "bg-white/20 hover:bg-white/35");
        return (
          <div key={c.id} role="group" aria-label={c.name ? `${c.name}, ${c.hex}` : c.hex} data-color={c.hex}
            onPointerEnter={(e) => { if (e.pointerType === "mouse") setActive(c.id); }}
            onClick={() => setActive(c.id)} onFocus={() => setActive(c.id)}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setActive((a) => (a === c.id ? null : a)); }}
            className={cn("relative flex min-w-0 shrink-0 flex-col justify-end overflow-hidden px-3 py-3 transition-all duration-300 ease-out motion-reduce:transition-none sm:h-full sm:basis-0 sm:items-center sm:px-1 sm:pb-5",
              light ? "text-black" : "text-white", on ? "h-28 sm:min-w-44 sm:grow-[2.5]" : "h-16 sm:min-w-[76px] sm:grow")}
            style={{ backgroundColor: c.hex }}>
            <div className={cn("absolute left-3 top-3 flex gap-1.5 transition-opacity duration-200 sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2", on ? "opacity-100" : "pointer-events-none opacity-0")}>
              <button type="button" className={chip} onClick={() => copy(c.hex)} aria-label={`Copy ${c.hex}`}><FontAwesomeIcon icon={faCopy} className="h-3 w-3" />HEX</button>
              <button type="button" className={chip} onClick={() => copy(rgba(c.hex))} aria-label={`Copy ${rgba(c.hex)}`}><FontAwesomeIcon icon={faCopy} className="h-3 w-3" />RGBA</button>
            </div>
            {canEdit && (
              <button type="button" title="Remove" aria-label={`Remove ${c.hex}`} onClick={(e) => { e.stopPropagation(); onRemove(c); }}
                className={cn("absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full transition-opacity duration-200", light ? "bg-black/10 hover:bg-black/25" : "bg-white/20 hover:bg-white/40", on ? "opacity-100" : "pointer-events-none opacity-0")}>
                <FontAwesomeIcon icon={faXmark} className="h-3 w-3" />
              </button>
            )}
            <p className="text-sm font-semibold tracking-wide sm:text-center">{c.hex.slice(1)}</p>
            <p className="max-w-full truncate text-[11px] opacity-90 sm:min-h-4 sm:text-center" title={c.name ?? undefined}>{c.name}</p>
          </div>
        );
      })}
      {canEdit && <AddColor first={!colors.length} onAdd={onAdd} />}
    </div>
  );
}

/** The plus stripe: colour picker, code and optional name. */
function AddColor({ first, onAdd }: { first: boolean; onAdd: (hex: string, name: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState("#2563EB");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const full = hex.startsWith("#") ? hex : `#${hex}`;
  const valid = /^#[0-9a-f]{6}$/i.test(full);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Add a colour" title="Add a colour"
          className="flex h-16 shrink-0 flex-col items-center justify-center gap-2 bg-neutral-900 text-white transition-colors hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:sticky sm:right-0 sm:z-10 sm:h-full sm:min-w-[76px] sm:grow sm:basis-0">
          <FontAwesomeIcon icon={faPlus} className="h-5 w-5" />
          {first && <span className="text-xs">Add the first colour</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-3">
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault();
          if (!valid || busy) return;
          setBusy(true);
          if (await onAdd(full, name)) { setName(""); setOpen(false); }
          setBusy(false);
        }}>
          <div className="flex gap-2">
            <input type="color" value={valid ? full : "#000000"} onChange={(e) => setHex(e.target.value.toUpperCase())} aria-label="Pick a colour" className="h-8 w-10 shrink-0 cursor-pointer rounded-md border bg-background p-1" />
            <Input autoFocus value={hex} onFocus={(e) => e.target.select()} onChange={(e) => setHex(e.target.value.trim().toUpperCase().slice(0, 7))} placeholder="#2563EB" aria-label="Colour code" className="h-8 font-mono text-xs" />
          </div>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Colour name" maxLength={40} className="h-8 text-xs" />
          <Button type="submit" size="sm" className="h-8 min-h-0 w-full text-xs" disabled={!valid || busy}>{busy ? "Adding" : "Add colour"}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
