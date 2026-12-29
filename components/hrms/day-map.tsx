"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { punchSource, sourceLabel } from "@/lib/hrms/punch-source";
import { cn } from "@/lib/utils";
import { AlertCircle, ExternalLink, Loader2, Map as MapIcon, MapPin } from "@/components/shared/fa-icons";
import { letterFor, type TrailOffice, type TrailPoint } from "./day-trail-types";

const DayTrailMap = dynamic(() => import("./day-trail-map"), { ssr: false, loading: () => <div className="h-full min-h-[360px] animate-pulse bg-gray-100" /> });

type Loc = { latitude?: number | null; longitude?: number | null; accuracy?: number | null; address?: string | null; place?: string | null; zone?: string | null; distance_meters?: number | null; request?: string | null } | null;
interface Day {
  date: string; kind: string; check_in: string | null; check_out: string | null; check_in_source: string | null; check_out_source: string | null; source: string | null;
  check_in_location: Loc; check_out_location: Loc; work_minutes: number | null; late_by: number; wfh_request: boolean;
  shift: { code: string | null; start: string | null; end: string | null } | null; leave: { name: string } | null; holiday: string | null; staff_reason: string | null; excused: boolean;
}
interface Ping { at: string; latitude: number | null; longitude: number | null; accuracy: number | null; error: string | null; flags: string[] | null; kind: string }
interface DayData { employee: { name: string; code: string; designation: string | null }; date: string; day: Day | null; pings: Ping[]; gaps: { from: string; to: string; minutes: number }[]; offices: TrailOffice[]; interval_minutes: number }

export const fmtTime = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
export const fmtMinutes = (m: number | null | undefined) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : "—");
const gps = (l: Loc) => typeof l?.latitude === "number" && typeof l?.longitude === "number";
const coords = (lat: number, lng: number) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
const ERR: Record<string, string> = { denied: "Location blocked by them", unavailable: "Location off on the device", timeout: "Location not found in time" };
const FLAG: Record<string, string> = { low_accuracy: "rough location", too_fast: "jumped too far too fast" };
/** The street address Keka sent, without its place name in front. Null when Keka recorded no location (a web clock-in). */
const streetOf = (l: Loc) => {
  if (!l?.address || l.request || gps(l)) return null;
  const a = l.place && l.address.startsWith(l.place + " · ") ? l.address.slice(l.place.length + 3) : l.address;
  return a && a !== l.place ? a : null;
};
const mapsLink = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

/** The map icon. Opens the day: punches, every location check and gaps, on a map. */
export function DayMapButton({ employeeId, date, className, label }: { employeeId: string; date: string; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} title="See this day on the map"
        className={cn("inline-flex items-center gap-1 rounded-md p-1 text-indigo-600 hover:bg-indigo-50", className)}>
        <MapIcon className="h-3.5 w-3.5" />{label && <span className="text-xs font-medium">{label}</span>}
      </button>
      {open && <DayMapDialog employeeId={employeeId} date={date} onClose={() => setOpen(false)} />}
    </>
  );
}

export function DayMapDialog({ employeeId, date, onClose }: { employeeId: string; date: string; onClose: () => void }) {
  const [data, setData] = useState<DayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<[number, number] | null>(null);
  useEffect(() => {
    fetch(`/api/hrms/attendance/day?employee_id=${employeeId}&date=${date}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Could not load the day"); setData(j); })
      .catch((e) => setError((e as Error).message));
  }, [employeeId, date]);

  // Everything with a map point, in time order: A = clock-in, then the checks, then clock-out.
  const points = useMemo<TrailPoint[]>(() => {
    if (!data?.day) return [];
    const d = data.day, out: (TrailPoint & { at: string })[] = [];
    if (d.check_in && gps(d.check_in_location)) out.push({ id: "in", at: d.check_in, latitude: d.check_in_location!.latitude!, longitude: d.check_in_location!.longitude!, label: `Clock-in ${fmtTime(d.check_in)}`, detail: d.check_in_location?.address ?? "", kind: "in" });
    for (const [i, p] of data.pings.entries()) {
      if (p.error || p.latitude == null || p.longitude == null || p.kind !== "check") continue;
      out.push({ id: `p${i}`, at: p.at, latitude: p.latitude, longitude: p.longitude, label: `Location check ${fmtTime(p.at)}`, detail: (p.flags ?? []).map((f) => FLAG[f] ?? f).join(", ") || coords(p.latitude, p.longitude), kind: p.flags?.length ? "bad" : "check" });
    }
    if (d.check_out && gps(d.check_out_location)) out.push({ id: "out", at: d.check_out, latitude: d.check_out_location!.latitude!, longitude: d.check_out_location!.longitude!, label: `Clock-out ${fmtTime(d.check_out)}`, detail: d.check_out_location?.address ?? "", kind: "out" });
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }, [data]);
  const letter = (id: string) => { const i = points.findIndex((p) => p.id === id); return i < 0 ? null : letterFor(i); };

  const d = data?.day;
  const title = new Date(date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const failed = (data?.pings ?? []).filter((p) => p.error);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-5 py-3">
          <DialogTitle className="text-base">Map view · {title}{data ? ` · ${data.employee.name}` : ""}</DialogTitle>
        </DialogHeader>
        {error ? <p className="p-8 text-center text-sm text-red-600">{error}</p> : !data ? (
          <p className="flex items-center justify-center gap-2 p-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading the day…</p>
        ) : (
          <div className="grid max-h-[75vh] md:grid-cols-[300px_1fr]">
            <div className="max-h-[75vh] space-y-4 overflow-y-auto border-r p-4 text-sm">
              {d && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <Info k="Shift" v={d.shift?.start ? `${d.shift.code ?? ""} ${d.shift.start.slice(0, 5)}–${d.shift.end?.slice(0, 5) ?? ""}` : "—"} />
                  <Info k="Hours" v={fmtMinutes(d.work_minutes)} />
                  <Info k="Arrival" v={!d.check_in ? "—" : d.wfh_request ? "WFH request" : d.late_by ? `${fmtMinutes(d.late_by)} late` : "On time"} warn={d.late_by > 0} />
                  <Info k="Checks" v={`${data.pings.filter((p) => p.kind === "check" && !p.error).length} ok${failed.length ? `, ${failed.length} failed` : ""}`} warn={failed.length > 0} />
                </div>
              )}
              {d?.leave && <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">On {d.leave.name}</p>}
              {d?.holiday && <p className="rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">{d.holiday}</p>}
              {d?.staff_reason && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Their reason: &ldquo;{d.staff_reason}&rdquo;{d.excused ? " · Excused" : ""}</p>}

              <Section title="Clock-in and clock-out">
                {!d?.check_in && !d?.check_out && <p className="text-xs text-muted-foreground">No punches this day.</p>}
                {d?.check_in && <Punch label="In" at={d.check_in} src={sourceLabel(punchSource(d, "in"))} l={d.check_in_location} letter={letter("in")} onFocus={setFocus} tone="text-green-600" />}
                {d?.check_out && <Punch label="Out" at={d.check_out} src={sourceLabel(punchSource(d, "out"))} l={d.check_out_location} letter={letter("out")} onFocus={setFocus} tone="text-red-600" />}
                {d?.check_in && !d.check_out && <p className="text-xs text-amber-700">No clock-out yet.</p>}
              </Section>

              <Section title={`Location checks (every ${data.interval_minutes} min)`}>
                {data.pings.filter((p) => p.kind === "check").length === 0 ? (
                  <p className="text-xs text-muted-foreground">{d?.check_in && ["web", "mobile"].includes(d.check_in_source ?? d.source ?? "") ? "No checks arrived. The app was probably closed." : "Checks run only on days they clock in from our app. Scanner and Keka days have none."}</p>
                ) : data.pings.filter((p) => p.kind === "check").map((p, i) => {
                  const id = `p${data.pings.indexOf(p)}`;
                  return (
                    <button key={i} type="button" disabled={p.latitude == null} onClick={() => p.latitude != null && setFocus([p.latitude, p.longitude!])}
                      className="flex w-full items-start gap-2 rounded-md px-1 py-1 text-left hover:bg-gray-50 disabled:hover:bg-transparent">
                      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white", p.error ? "bg-gray-400" : p.flags?.length ? "bg-amber-500" : "bg-indigo-500")}>{p.error ? "!" : letter(id)}</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium">{fmtTime(p.at)}</span>
                        <span className={cn("block text-[11px]", p.error ? "text-red-600" : "text-gray-500")}>
                          {p.error ? ERR[p.error] ?? p.error : coords(p.latitude!, p.longitude!)}{p.accuracy ? ` · ±${Math.round(p.accuracy)} m` : ""}
                        </span>
                        {!!p.flags?.length && <span className="block text-[11px] text-amber-700">{p.flags.map((f) => FLAG[f] ?? f).join(", ")}</span>}
                      </span>
                    </button>
                  );
                })}
                {data.gaps.map((g, i) => (
                  <p key={i} className="flex items-start gap-1.5 rounded-md bg-red-50 px-2 py-1.5 text-[11px] text-red-700">
                    <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />No location {fmtTime(g.from)} – {fmtTime(g.to)} ({fmtMinutes(g.minutes)})
                  </p>
                ))}
              </Section>
            </div>
            <div className="relative min-h-[360px]">
              {points.length ? <DayTrailMap points={points} offices={data.offices} focus={focus} /> : (streetOf(d?.check_in_location ?? null) || streetOf(d?.check_out_location ?? null)) ? (
                <iframe
                  title="Punch address on the map"
                  className="absolute inset-0 h-full w-full border-0"
                  loading="lazy" referrerPolicy="no-referrer"
                  src={`https://maps.google.com/maps?q=${encodeURIComponent((streetOf(d?.check_in_location ?? null) || streetOf(d?.check_out_location ?? null))!)}&z=16&output=embed`}
                />
              ) : (
                <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-2 bg-gray-50 p-6 text-center">
                  <MapPin className="h-6 w-6 text-gray-300" />
                  <p className="text-sm font-medium text-gray-700">No map points for this day</p>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    {d?.check_in_source === "keka" || d?.check_out_source === "keka"
                      ? "Keka did not record a location for this punch (a web clock-in has none). Clock-ins in our app always show on the map."
                      : "Map points come from clock-ins and location checks in our app."}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Info({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return <div className="rounded-lg bg-gray-50 px-2.5 py-1.5"><p className="text-[10px] uppercase tracking-wide text-gray-400">{k}</p><p className={cn("font-medium", warn ? "text-amber-700" : "text-gray-800")}>{v}</p></div>;
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{title}</p><div className="space-y-1">{children}</div></div>;
}
function Punch({ label, at, src, l, letter, onFocus, tone }: { label: string; at: string; src: string; l: Loc; letter: string | null; onFocus: (c: [number, number]) => void; tone: string }) {
  const place = l?.zone === "office" ? "Office" : l?.address || l?.place || null;
  return (
    <div className="flex items-start gap-2 rounded-md px-1 py-1">
      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-semibold", tone)}>{letter ?? label[0]}</span>
      <div className="min-w-0 text-xs">
        <p><span className="font-medium">{label} {fmtTime(at)}</span>{src && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">{src}</span>}</p>
        {place && <p className="mt-0.5 text-[11px] text-gray-500">{place}{typeof l?.distance_meters === "number" ? ` · ${Math.round(l.distance_meters)} m from office` : ""}</p>}
        {gps(l) ? (
          <button type="button" onClick={() => onFocus([l!.latitude!, l!.longitude!])} className="text-[11px] text-indigo-600 hover:underline">{coords(l!.latitude!, l!.longitude!)}</button>
        ) : streetOf(l) ? (
          <a href={mapsLink(streetOf(l)!)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline">Open in Google Maps<ExternalLink className="h-2.5 w-2.5" /></a>
        ) : null}
      </div>
    </div>
  );
}
