"use client";

import { useEffect } from "react";
import { MapContainer, TileLayer, Marker, Circle, Polyline, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { letterFor, type TrailOffice, type TrailPoint } from "./day-trail-types";

// Same guard as the attendance map: a remount can leave a stale id on the container.
type MapProto = { _initContainer: (id: string | HTMLElement) => void };
const proto = L.Map.prototype as unknown as MapProto & { __vvPatched?: boolean };
if (!proto.__vvPatched) {
  const original = proto._initContainer;
  proto._initContainer = function (this: L.Map, id: string | HTMLElement) {
    const el = (typeof id === "string" ? document.getElementById(id) : id) as (HTMLElement & { _leaflet_id?: number }) | null;
    if (el?._leaflet_id) delete el._leaflet_id;
    return original.call(this, id);
  };
  proto.__vvPatched = true;
}

/** One day's points on a map: clock-in, location checks every N minutes, clock-out, joined in order. */

const COLORS: Record<TrailPoint["kind"], string> = { in: "#16a34a", out: "#dc2626", check: "#4f46e5", bad: "#d97706" };

function pin(letter: string, color: string) {
  return L.divIcon({
    className: "",
    html: `<div style="width:24px;height:24px;border-radius:50%;background:${color};color:#fff;font:600 11px Poppins,sans-serif;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.35)">${letter}</div>`,
    iconSize: [24, 24], iconAnchor: [12, 12],
  });
}

function Fit({ points, focus }: { points: [number, number][]; focus: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (focus) { map.setView(focus, Math.max(map.getZoom(), 17)); return; }
    if (points.length === 1) map.setView(points[0], 16);
    else if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 17 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(points), focus?.[0], focus?.[1]]);
  return null;
}


export default function DayTrailMap({ points, offices, focus }: { points: TrailPoint[]; offices: TrailOffice[]; focus: [number, number] | null }) {
  const coords = points.map((p) => [p.latitude, p.longitude] as [number, number]);
  const center = coords[0] ?? (offices[0] ? [offices[0].latitude, offices[0].longitude] : [17.385, 78.4867]);
  return (
    <MapContainer center={center as [number, number]} zoom={15} style={{ height: "100%", minHeight: 360, width: "100%" }}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {offices.map((o) => <Circle key={o.id} center={[o.latitude, o.longitude]} radius={o.radius_meters} pathOptions={{ color: "#4f46e5", weight: 1, fillOpacity: 0.06 }} />)}
      {coords.length > 1 && <Polyline positions={coords} pathOptions={{ color: "#6366f1", weight: 3, opacity: 0.6, dashArray: "6 6" }} />}
      {points.map((p, i) => (
        <Marker key={p.id} position={[p.latitude, p.longitude]} icon={pin(letterFor(i), COLORS[p.kind])}>
          <Popup><strong>{letterFor(i)} · {p.label}</strong><br />{p.detail}</Popup>
        </Marker>
      ))}
      <Fit points={coords} focus={focus} />
    </MapContainer>
  );
}
