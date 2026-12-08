"use client";

import { useCallback, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { saveAccountMeta } from "@/lib/user-prefs";

/**
 * Each person's own favorite brands. Saved on their account (so they follow them to any device)
 * and kept in the browser to show at once. Account data travels with every request, so only
 * the first 8 characters of each brand id are kept.
 */
const short = (id: string) => id.slice(0, 8);
const store = new Map<string, string[]>();
const listeners = new Set<() => void>();
const NONE: string[] = [];
const cacheKey = (user: string) => `vividview-fav-brands:${user}`;
const clean = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function read(user: string): string[] {
  let list = store.get(user);
  if (!list) {
    try { list = clean(JSON.parse(localStorage.getItem(cacheKey(user)) ?? "[]")); } catch { list = []; }
    store.set(user, list);
  }
  return list;
}

function write(user: string, list: string[]) {
  store.set(user, list);
  try { localStorage.setItem(cacheKey(user), JSON.stringify(list)); } catch {}
  listeners.forEach((l) => l());
}

/** Stars clicked but not saved yet (true = add). */
const pending = new Map<string, boolean>();
let saving = false;
const withChanges = (list: string[], changes: Map<string, boolean>) => {
  const same = list.filter((x) => changes.get(x) !== false);
  return [...same, ...[...changes].filter(([k, add]) => add && !same.includes(k)).map(([k]) => k)];
};

/** The first click saves at once; clicks made meanwhile go together in the next save. */
async function save(user: string) {
  if (saving) return;
  saving = true;
  while (pending.size) {
    const batch = new Map(pending);
    pending.clear();
    let error: string | null = null;
    try {
      // On top of what the account holds now: it may have changed on another device.
      const { data, error: e } = await createClient().auth.getUser();
      const saved = clean(data.user?.user_metadata?.favorite_brands), next = withChanges(saved, batch);
      error = e?.message ?? (next.join() === saved.join() ? null : await saveAccountMeta({ favorite_brands: next }));
    } catch { error = "offline"; }
    if (error) {
      // Put back what wasn't saved, except stars clicked again since.
      write(user, withChanges(read(user), new Map([...batch].filter(([k]) => !pending.has(k)).map(([k, add]) => [k, !add]))));
      toast.error("Could not save your favorite. Please try again.");
    }
  }
  saving = false;
}

/** The account's saved favorites, read once per page load. */
export function cacheFavoriteBrands(user: string, saved: unknown) {
  if (!saving) write(user, clean(saved));
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useFavoriteBrands() {
  const user = useShellProfile()?.user_id ?? "";
  const list = useSyncExternalStore(subscribe, () => (user ? read(user) : NONE), () => NONE);
  const isFavorite = useCallback((id: string) => list.includes(short(id)), [list]);
  const toggle = useCallback((id: string) => {
    if (!user) return;
    const key = short(id), add = !read(user).includes(key);
    write(user, withChanges(read(user), new Map([[key, add]])));
    pending.set(key, add);
    void save(user);
  }, [user]);
  return { isFavorite, toggle };
}
