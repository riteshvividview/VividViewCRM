import type { SupabaseClient } from "@supabase/supabase-js";

/** The CEO's rules for location checks during working hours (hr_settings.location_rules). */
export interface LocationRules {
  /** Location checks are on. */
  enabled: boolean;
  /** Minutes between checks while someone is clocked in from the app. */
  interval_minutes: number;
  /** HRMS can't be opened while location is off. */
  require_to_open: boolean;
}

export const DEFAULT_LOCATION_RULES: LocationRules = { enabled: false, interval_minutes: 30, require_to_open: true };

/** A check counts as missed when nothing arrived for this many intervals. */
export const GAP_FACTOR = 1.5;
/** Locations less accurate than this (metres) are flagged. */
export const LOW_ACCURACY_M = 1000;
/** Moving faster than this between two checks (km/h) is flagged. */
export const MAX_SPEED_KMH = 150;

export function readLocationRules(raw: unknown): LocationRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<LocationRules>;
  const interval = Number(r.interval_minutes);
  return {
    enabled: r.enabled === true,
    interval_minutes: Number.isInteger(interval) && interval >= 5 && interval <= 240 ? interval : DEFAULT_LOCATION_RULES.interval_minutes,
    require_to_open: r.require_to_open !== false,
  };
}

export async function getLocationRules(admin: SupabaseClient, workspaceId: string): Promise<LocationRules> {
  const { data, error } = await admin.from("hr_settings").select("location_rules").eq("workspace_id", workspaceId).maybeSingle();
  // Before RUN-ME-76 the column doesn't exist: checks are simply off.
  if (error || !data) return DEFAULT_LOCATION_RULES;
  return readLocationRules(data.location_rules);
}

/** Days started from the app (not the scanner) are the ones whose location is checked. */
export const APP_SOURCES = ["mobile", "web"];

/** People who are never checked: no timings (CEOs), freelancers, and anyone the CEO switched off. */
export const locationExempt = (e: { time_type?: string | null; employment_type?: string | null; location_exempt?: boolean | null } | null | undefined) =>
  !e || e.time_type === "no_timings" || e.employment_type === "freelancer" || e.location_exempt === true;

export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface Ping { at: string; latitude: number | null; longitude: number | null; accuracy: number | null; error: string | null; flags: string[]; kind: string }

/** Warning signs for a new location, compared with the last good one. */
export function flagsFor(p: { latitude: number; longitude: number; accuracy: number | null }, at: Date, prev: Ping | null): string[] {
  const flags: string[] = [];
  if (p.accuracy != null && p.accuracy > LOW_ACCURACY_M) flags.push("low_accuracy");
  if (prev && prev.latitude != null && prev.longitude != null) {
    const hours = (at.getTime() - new Date(prev.at).getTime()) / 3_600_000;
    const km = distanceKm(prev as { latitude: number; longitude: number }, p);
    // Ignore small moves (GPS drift) and give very close checks a minimum time window.
    if (km > 5 && km / Math.max(hours, 1 / 60) > MAX_SPEED_KMH) flags.push("too_fast");
  }
  return flags;
}

/**
 * Missed checks between clock-in and clock-out (or now): any stretch longer than
 * interval x GAP_FACTOR without a good location. Returns the stretches.
 */
export function findGaps(pings: Ping[], from: string, to: string, intervalMinutes: number): { from: string; to: string; minutes: number }[] {
  const limit = intervalMinutes * GAP_FACTOR * 60_000;
  const good = pings.filter((p) => !p.error && p.latitude != null).map((p) => new Date(p.at).getTime()).sort((a, b) => a - b);
  const start = new Date(from).getTime(), end = new Date(to).getTime();
  const points = [start, ...good.filter((t) => t > start && t < end), end];
  const gaps: { from: string; to: string; minutes: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    if (points[i] - points[i - 1] > limit) {
      gaps.push({ from: new Date(points[i - 1]).toISOString(), to: new Date(points[i]).toISOString(), minutes: Math.round((points[i] - points[i - 1]) / 60_000) });
    }
  }
  return gaps;
}
