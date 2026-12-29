"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useShellProfile } from "@/lib/supabase/profile-context";
import { toast } from "sonner";

type Gap = { from: string; to: string; minutes: number };
type PingRow = { at: string; latitude: number; longitude: number; accuracy: number | null; flags: string[]; kind: string };
type Person = {
  employee_id: string; name: string; code: string | null; work_mode: string | null;
  check_in: string; check_out: string | null; checks: number;
  failed: { at: string; error: string }[]; flags: { at: string; flags: string[] }[];
  gaps: Gap[]; missed_minutes: number; pings: PingRow[];
};

const time = (d: string) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const FLAG: Record<string, string> = { low_accuracy: "Rough location (over 1 km)", too_fast: "Moved impossibly fast" };
const ERR: Record<string, string> = { denied: "Location blocked", unavailable: "Location off or not found", timeout: "Location took too long" };
const KIND: Record<string, string> = { clock_in: "Clock-in", clock_out: "Clock-out", check: "Check" };

/** For HR and the CEO: location checks of everyone who clocked in from the app on a day. */
export function LocationChecksReport({ date: given, embedded = false }: { date?: string; embedded?: boolean }) {
  const role = useShellProfile()?.role;
  const allowed = role === "super_admin" || role === "hr";
  const [picked, setDate] = useState(today());
  const date = given ?? picked;
  const [data, setData] = useState<{ rules: { enabled: boolean; interval_minutes: number }; people: Person[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    setData(null);
    fetch(`/api/hrms/attendance/location/report?date=${date}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.ok) setData(j); else toast.error(j.error ?? "Could not load");
    });
  }, [date]);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  if (!allowed) return <p className="py-16 text-center text-sm text-muted-foreground">Only HR or the CEO can see location checks.</p>;

  return (
    <div className="space-y-5">
      {embedded ? <h3 className="text-sm font-semibold">Location checks during working hours (app clock-ins)</h3>
        : <PageHeader title="Location checks" subtitle="Everyone who clocked in from the app: where they were, and when their location couldn't be checked" />}
      <div className="flex flex-wrap items-center gap-3">
        {!embedded && <Input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" />}
        {data && (
          <span className="text-xs text-muted-foreground">
            {data.rules.enabled ? `Checks every ${data.rules.interval_minutes} minutes. A stretch longer than ${Math.round(data.rules.interval_minutes * 1.5)} minutes without a location counts as missed.` : "Location checks are off."}{" "}
            <Link href="/dashboard/hrms/settings" className="underline">Settings</Link>
          </span>
        )}
      </div>

      {!data ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
        : data.people.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Nobody clocked in from the app on this day.</p>
        : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr><th className="p-3">Person</th><th className="p-3">Clocked in</th><th className="p-3">Checks</th><th className="p-3">Missed</th><th className="p-3">Warnings</th><th className="p-3" /></tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <Fragment key={p.employee_id}>
                    <tr className="border-b last:border-0 align-top">
                      <td className="p-3"><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.code}{p.work_mode === "work_from_home" ? " · Work from home" : ""}</p></td>
                      <td className="p-3 whitespace-nowrap">{time(p.check_in)} to {p.check_out ? time(p.check_out) : "now"}</td>
                      <td className="p-3">{p.checks}</td>
                      <td className="p-3">
                        {p.gaps.length === 0 ? <Badge variant="outline" className="border-green-200 bg-green-50 text-green-700">None</Badge> : (
                          <div className="space-y-0.5">
                            <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">{dur(p.missed_minutes)}</Badge>
                            {p.gaps.map((g) => <p key={g.from} className="text-xs text-muted-foreground">{time(g.from)} to {time(g.to)}</p>)}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-xs">
                        {p.failed.length === 0 && p.flags.length === 0 ? <span className="text-muted-foreground">None</span> : (
                          <div className="space-y-0.5">
                            {p.failed.map((f) => <p key={f.at} className="text-red-700">{time(f.at)}: {ERR[f.error] ?? f.error}</p>)}
                            {p.flags.map((f) => <p key={f.at} className="text-amber-700">{time(f.at)}: {f.flags.map((x) => FLAG[x] ?? x).join(", ")}</p>)}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right"><button className="text-xs font-medium text-primary underline" onClick={() => setOpen(open === p.employee_id ? null : p.employee_id)}>{open === p.employee_id ? "Hide" : "Places"}</button></td>
                    </tr>
                    {open === p.employee_id && (
                      <tr className="border-b bg-muted/20"><td colSpan={6} className="p-3">
                        {p.pings.length === 0 ? <p className="text-xs text-muted-foreground">No locations recorded.</p> : (
                          <ul className="grid gap-1 text-xs sm:grid-cols-2">
                            {p.pings.map((x) => (
                              <li key={x.at} className="flex gap-2">
                                <span className="w-20 shrink-0 text-muted-foreground">{time(x.at)}</span>
                                <span className="w-16 shrink-0">{KIND[x.kind] ?? x.kind}</span>
                                <a className="text-primary underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${x.latitude},${x.longitude}`}>Open map</a>
                                <span className="text-muted-foreground">{x.accuracy != null ? `within ${Math.round(x.accuracy)} m` : ""}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}
