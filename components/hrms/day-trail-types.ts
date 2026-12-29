/** Shared by the day map and its Leaflet part (kept apart so Leaflet only loads in the browser). */
export interface TrailPoint { id: string; latitude: number; longitude: number; label: string; detail: string; kind: "in" | "out" | "check" | "bad" }
export interface TrailOffice { id: string; name: string; latitude: number; longitude: number; radius_meters: number }
/** Letters A, B, C… as Keka shows them; after Z it goes on with numbers. */
export const letterFor = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
