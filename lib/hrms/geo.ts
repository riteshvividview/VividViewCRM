// Reading the device location for punches and location checks.
// Laptops often fail the high-accuracy (GPS) read, so a normal read (Wi-Fi based) is tried next.

export type GeoFix = { latitude: number; longitude: number; accuracy: number };
export type GeoError = "denied" | "timeout" | "unavailable" | "unsupported";

function once(opts: PositionOptions): Promise<GeoFix | GeolocationPositionError> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => resolve(e),
      opts,
    );
  });
}

export async function readPosition(fresh = true): Promise<GeoFix | GeoError> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return "unsupported";
  const first = await once({ enableHighAccuracy: true, timeout: 12000, maximumAge: fresh ? 0 : 60000 });
  if ("latitude" in first) return first;
  if (first.code === 1) return "denied";
  const second = await once({ enableHighAccuracy: false, timeout: 20000, maximumAge: 120000 });
  if ("latitude" in second) return second;
  return second.code === 1 ? "denied" : second.code === 3 ? "timeout" : "unavailable";
}

const isPhoneUA = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const isWindows = () => typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

/** A plain message telling the person what to turn on. */
export function geoErrorMessage(e: GeoError): string {
  if (e === "unsupported") return "This browser can't share your location.";
  if (e === "denied") return "Location is blocked. Allow location for this site in your browser settings, then try again.";
  if (isPhoneUA()) return "Could not get your location. Turn on location (GPS) on your phone and try again.";
  if (isWindows()) return "Could not get your location. On Windows open Settings > Privacy & security > Location, turn on Location services and \"Let desktop apps access your location\", then try again.";
  return "Could not get your location. Turn on location services for your computer and browser, then try again.";
}
