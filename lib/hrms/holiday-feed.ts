import type { SupabaseClient } from "@supabase/supabase-js";

/** Google's public India holiday calendar: free, no key. */
const FEED = "https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics";

export interface FeedDay { uid: string; date: string; name: string; tentative: boolean }

/** Festivals celebrated here that the calendar lists only as observances. */
const FESTIVALS = /^(New Year's Day|Makar Sankranti|Ugadi|Maha Shivaratri|Ganesh Chaturthi|Vinayaka Chathurthi|Raksha Bandhan|Naraka Chaturdasi|Maha Navami)$/i;

/** Public holidays, plus the festivals above, from the feed between two dates (it covers up to about 5 years ahead). */
export async function fetchPublicHolidays(from: string, to: string): Promise<FeedDay[]> {
  const res = await fetch(FEED, { cache: "no-store" });
  if (!res.ok) throw new Error(`Holiday calendar answered ${res.status}`);
  const text = (await res.text()).replace(/\r?\n[ \t]/g, ""); // unfold long lines
  const out: FeedDay[] = [];
  for (const block of text.split("BEGIN:VEVENT").slice(1)) {
    const get = (k: string) => block.match(new RegExp(`^${k}[^:]*:(.*)$`, "m"))?.[1]?.trim() ?? "";
    const d = get("DTSTART").match(/^(\d{4})(\d{2})(\d{2})/);
    const desc = get("DESCRIPTION");
    if (!d) continue;
    const date = `${d[1]}-${d[2]}-${d[3]}`;
    if (date < from || date > to) continue;
    const name = get("SUMMARY").replace(/\\,/g, ",").replace(/\s*\(tentative\)\s*/i, "").trim();
    if (!/^Public holiday/i.test(desc) && !FESTIVALS.test(name)) continue;
    out.push({ uid: get("UID") || `${date}-${name}`, date, name, tentative: /tentative/i.test(desc) || /tentative/i.test(get("SUMMARY")) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const lastRun = new Map<string, number>();

/**
 * Adds the feed's public holidays as Optional (pay and attendance don't change until the CEO
 * makes one a Company holiday). Skips dates that already have a holiday and ones the CEO removed.
 * Runs at most every 6 hours per workspace.
 */
export async function syncHolidayFeed(admin: SupabaseClient, workspaceId: string, today: string, force = false, year?: number): Promise<{ added: number; error?: string }> {
  // The year being looked at (past days are left alone), or this year and next.
  const y = year ?? Number(today.slice(0, 4));
  const runKey = `${workspaceId}|${year ?? "default"}`;
  if (!force && Date.now() - (lastRun.get(runKey) ?? 0) < 6 * 3600_000) return { added: 0 };
  lastRun.set(runKey, Date.now());
  try {
    const start = `${y}-01-01` > today ? `${y}-01-01` : today;
    const to = year ? `${y}-12-31` : `${y + 1}-12-31`;
    if (start > to) return { added: 0 };
    const days = await fetchPublicHolidays(start, to);
    if (!days.length) return { added: 0 };
    const [{ data: have }, { data: dismissed }] = await Promise.all([
      admin.from("hr_holidays").select("date, source_uid").eq("workspace_id", workspaceId).gte("date", start).lte("date", to),
      admin.from("hr_holiday_dismissed").select("source_uid").eq("workspace_id", workspaceId),
    ]);
    const takenDates = new Set((have ?? []).map((h) => h.date as string));
    const knownUids = new Set([...(have ?? []).map((h) => h.source_uid as string | null), ...(dismissed ?? []).map((d) => d.source_uid as string)].filter(Boolean));
    const rows = [];
    for (const d of days) {
      if (knownUids.has(d.uid) || takenDates.has(d.date)) continue;
      takenDates.add(d.date);
      rows.push({ workspace_id: workspaceId, name: d.name, date: d.date, holiday_type: "optional", source: "google", source_uid: d.uid, tentative: d.tentative });
    }
    if (!rows.length) return { added: 0 };
    const { error } = await admin.from("hr_holidays").upsert(rows, { onConflict: "workspace_id,source_uid", ignoreDuplicates: true });
    return error ? { added: 0, error: error.message } : { added: rows.length };
  } catch (e) {
    lastRun.delete(runKey);
    return { added: 0, error: (e as Error).message };
  }
}
