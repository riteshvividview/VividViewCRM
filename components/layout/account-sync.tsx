"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { cacheFavoriteBrands } from "@/modules/tasks/lib/favorite-brands";
import { cacheUserPrefs } from "@/lib/user-prefs";
import { cacheNotificationPrefs } from "@/modules/notifications/preferences";

/** Sent once per page load with the account's saved values. */
export const ACCOUNT_META_EVENT = "account:meta";

/**
 * Loads the preferences saved on the signed-in account into this browser once
 * per page load, so a choice made on one device applies on every other one.
 */
export function AccountSync() {
  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => {
      const meta = data.user?.user_metadata ?? {};
      if (meta.prefs && typeof meta.prefs === "object") cacheUserPrefs(meta.prefs);
      if (meta.notification_prefs && typeof meta.notification_prefs === "object") cacheNotificationPrefs(meta.notification_prefs);
      if (data.user) cacheFavoriteBrands(data.user.id, meta.favorite_brands);
      if (data.user) window.dispatchEvent(new CustomEvent(ACCOUNT_META_EVENT, { detail: meta }));
    }).catch(() => {});
  }, []);
  return null;
}
