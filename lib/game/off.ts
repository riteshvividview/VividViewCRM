"use client";

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useFeature } from "@/lib/supabase/profile-context";
import { stopSounds } from "./sound";

/**
 * "The game was just switched off": hides every part of the game in this tab at once, without waiting for the server.
 * It stays hidden until the server says the game is on again.
 */
let off = false;
let count = 0;
const listeners = new Set<() => void>();
const toasts = new Set<string | number>();
const set = (v: boolean) => {
  if (off === v) return;
  off = v;
  // The layer the comic effects are drawn on.
  document.querySelectorAll<HTMLElement>("canvas.sakuga-fx").forEach((c) => { c.style.display = v ? "none" : ""; });
  listeners.forEach((l) => l());
};

export function hideGame() {
  count++;
  set(true);
  stopSounds();
  toasts.forEach((id) => toast.dismiss(id));
  toasts.clear();
  try { sessionStorage.removeItem("dg-session"); } catch {}
}
export const showGame = () => set(false);
export const isGameHidden = () => off;
/** Goes up each time the game is hidden, so an answer asked for earlier can't bring it back. */
export const hideCount = () => count;

/** A game message that disappears together with the game. */
export function gameToast(text: string, options?: Parameters<typeof toast>[1]) {
  if (!off) toasts.add(toast(text, options));
}

const store = { subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }, get: () => off, server: () => false };
export const useGameHidden = () => useSyncExternalStore(store.subscribe, store.get, store.server);
/** The game is on for me and hasn't just been switched off. */
export function useGameOn() {
  const hidden = useGameHidden();
  return useFeature("draw_guess") && !hidden;
}
