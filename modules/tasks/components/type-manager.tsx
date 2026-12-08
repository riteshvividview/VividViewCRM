"use client";

import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faGripVertical, faTrashCan } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TaskType } from "../types";
import { cn } from "@/lib/utils";

const PALETTE = ["#5b6472", "#8a6a45", "#0e7490", "#15803d", "#6d28d9", "#1d4ed8", "#be185d", "#b45309", "#0f766e", "#4d7c0f"];

/** Create / rename / recolour / reorder / delete task types (card colours). */
export function TypeManagerDialog({ open, onOpenChange, types: saved, onChange }: {
  open: boolean; onOpenChange: (o: boolean) => void; types: TaskType[]; onChange: () => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[2]);

  // While dragging, and until the saved order arrives, the list shows this order.
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { setOrder(null); }, [saved]);
  const types = order ? [...saved].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : saved;
  const ids = types.map((t) => t.id);
  const moved = (id: string, to: number) => { const o = ids.filter((x) => x !== id); o.splice(to, 0, id); return o; };
  async function saveOrder(o: string[]) { if (!(await call("PATCH", { order: o }))) setOrder(null); }
  /** Follows the pointer on the whole window: the row itself moves in the list while it is dragged. */
  function startDrag(id: string) {
    const before = ids.join();
    let now = ids;
    setDragging(id);
    const move = (e: PointerEvent) => {
      const rows = [...(list.current?.children ?? [])].map((r) => r.getBoundingClientRect());
      const under = rows.findIndex((r) => e.clientY < r.bottom);
      const to = under < 0 ? rows.length - 1 : under;
      if (to === now.indexOf(id)) return;
      now = now.filter((x) => x !== id);
      now.splice(to, 0, id);
      setOrder(now);
    };
    const end = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setDragging(null);
      if (e.type === "pointercancel") setOrder(null);
      else if (now.join() !== before) void saveOrder(now);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  async function call(method: string, body?: unknown, qs = "") {
    const res = await fetch(`/api/tasks/types${qs}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? "Failed"); return false; }
    onChange();
    return true;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Task types</DialogTitle></DialogHeader>
        <p className="-mt-2 text-xs text-muted-foreground">A task&apos;s type sets its card colour on boards and calendars. Drag the handle to reorder.</p>
        <div ref={list} className="max-h-72 space-y-1 overflow-y-auto">
          {types.map((t) => (
            <div key={t.id} className={cn("group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/50", dragging === t.id && "bg-muted shadow-sm")}>
              <button type="button" aria-label={`Move ${t.name}`} title="Drag to reorder (or use the arrow keys)"
                className="flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 hover:text-foreground active:cursor-grabbing"
                onPointerDown={(e) => { if (e.button === 0) startDrag(t.id); }}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  const to = ids.indexOf(t.id) + (e.key === "ArrowUp" ? -1 : 1);
                  if (to >= 0 && to < ids.length) { const o = moved(t.id, to); setOrder(o); void saveOrder(o); }
                }}>
                <FontAwesomeIcon icon={faGripVertical} className="h-3.5 w-3.5" />
              </button>
              <label className="relative h-6 w-6 shrink-0 cursor-pointer rounded" style={{ backgroundColor: t.color }}>
                <input type="color" className="absolute inset-0 opacity-0" defaultValue={t.color} onBlur={(e) => e.target.value !== t.color && call("PATCH", { id: t.id, color: e.target.value })} />
              </label>
              <Input defaultValue={t.name} className="h-8 border-transparent bg-transparent text-sm hover:border-border"
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) call("PATCH", { id: t.id, name: v }); }} />
              <button className="opacity-0 group-hover:opacity-60" aria-label={`Delete ${t.name}`}
                onClick={() => window.confirm(`Delete "${t.name}"? Tasks of this type become untyped.`) && call("DELETE", undefined, `?id=${t.id}`)}>
                <FontAwesomeIcon icon={faTrashCan} className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="space-y-2 border-t pt-3">
          <div className="flex gap-1.5">
            {PALETTE.map((c) => <button key={c} onClick={() => setColor(c)} className="h-5 w-5 rounded" style={{ backgroundColor: c, outline: color === c ? "2px solid currentColor" : undefined, outlineOffset: 2 }} />)}
          </div>
          <div className="flex gap-2">
            <Input placeholder="New type name" value={name} onChange={(e) => setName(e.target.value)}
              onKeyDown={async (e) => { if (e.key === "Enter" && name.trim() && await call("POST", { name, color })) setName(""); }} />
            <Button disabled={!name.trim()} onClick={async () => { if (await call("POST", { name, color })) setName(""); }}>Add</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
