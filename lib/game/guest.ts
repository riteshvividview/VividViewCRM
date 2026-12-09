import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allFeatures, forgetDev } from "@/lib/dev/server";

/**
 * The guest link to Draw and Guess: one fixed link the developer can send to people who have no account.
 * The link's code lives in the developer's settings table (row "game_guest"); making a new link stops the old one.
 * Guests are kept only in a signed cookie in their own browser. Nothing about them is stored.
 */
const KEY = "game_guest";
export const GUEST_COOKIE = "dg-guest";
const DAY = 24 * 3600;

interface Link { token: string; workspace: string }
const read = (d: string | null | undefined): Link | null => { try { const j = JSON.parse(d ?? ""); return j?.token && j?.workspace ? j : null; } catch { return null; } };

export async function guestLink(admin: SupabaseClient): Promise<Link | null> {
  return read((await allFeatures(admin)).find((f) => f.key === KEY)?.description);
}

/** Makes the link (or a new one, which stops the old one). */
export async function newGuestLink(admin: SupabaseClient, workspace: string): Promise<Link | string> {
  const link = { token: randomBytes(12).toString("base64url"), workspace };
  const { error } = await admin.from("dev_features").upsert({ key: KEY, name: "Game guest link", description: JSON.stringify(link), enabled: false, mode: "all", user_ids: [], updated_at: new Date().toISOString() });
  forgetDev();
  return error ? error.message : link;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The link is right and the game is switched on. */
export async function openGuestLink(admin: SupabaseClient, token: string): Promise<Link | null> {
  const features = await allFeatures(admin);
  if (!features.find((f) => f.key === "draw_guess")?.enabled) return null;
  const link = read(features.find((f) => f.key === KEY)?.description);
  return link && typeof token === "string" && same(link.token, token) ? link : null;
}

export interface Guest { id: string; name: string }
const sign = (v: string) => createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!).update(v).digest("base64url");

/** The cookie for a guest: their name, a random id, and the link they came in with (a new link signs them out). */
export function guestCookie(name: string, token: string): { value: string; guest: Guest } {
  const guest = { id: "guest-" + randomBytes(6).toString("hex"), name };
  const body = Buffer.from(JSON.stringify({ ...guest, t: token, exp: Date.now() + DAY * 1000 })).toString("base64url");
  return { value: `${body}.${sign(body)}`, guest };
}
export const GUEST_COOKIE_AGE = DAY;

export function readGuest(value: string | undefined, token: string): Guest | null {
  if (!value) return null;
  const [body, mac] = value.split(".");
  if (!body || !mac || !same(sign(body), mac)) return null;
  try {
    const j = JSON.parse(Buffer.from(body, "base64url").toString());
    if (j.t !== token || j.exp < Date.now()) return null;
    return { id: j.id, name: j.name };
  } catch { return null; }
}

/** 2 to 24 letters, digits, spaces or simple marks. */
export const cleanName = (v: unknown) => (typeof v === "string" ? v.replace(/[^\p{L}\p{N} ._'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 24) : "");
