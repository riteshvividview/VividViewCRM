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

let saving: Promise<void> = Promise.resolve();
let waiting = 0;

/** The account's saved favorites, read once per page load. */
export function cacheFavoriteBrands(user: string, saved: unknown) {
  if (!waiting) write(user, clean(saved));
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useFavoriteBrands() {
  const user = useShellProfile()?.user_id ?? "";
  const list = useSyncExternalStore(subscribe, () => (user ? read(user) : NONE), () => NONE);
  const isFavorite = useCallback((id: string) => list.includes(short(id)), [list]);
  const toggle = useCallback((id: string) => {
    if (!user) return;
    const key = short(id), add = !read(user).includes(key);
    const apply = (l: string[]) => (add ? [...l.filter((x) => x !== key), key] : l.filter((x) => x !== key));
    write(user, apply(read(user)));
    waiting++;
    // One after another, each on top of what the account holds now (it may have changed on another device).
    saving = saving.then(async () => {
      let error: string | null = null;
      try {
        const { data, error: e } = await createClient().auth.getUser();
        error = e?.message ?? await saveAccountMeta({ favorite_brands: apply(clean(data.user?.user_metadata?.favorite_brands)) });
      } catch { error = "offline"; }
      waiting--;
      if (error) {
        write(user, add ? read(user).filter((x) => x !== key) : [...read(user), key]);
        toast.error("Could not save your favorite. Please try again.");
      }
    });
  }, [user]);
  return { isFavorite, toggle };
}
