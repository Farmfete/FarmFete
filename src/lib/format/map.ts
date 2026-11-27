/** Map pins: parse a pasted Google Maps / OpenStreetMap link or "lat, lng" text. */

export type LatLng = { lat: number; lng: number };

const valid = (lat: number, lng: number): LatLng | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
    ? { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }
    : null;

/**
 * Accepts:
 *   "19.0760, 72.8777"
 *   https://www.google.com/maps/place/.../@19.0760,72.8777,15z
 *   https://www.google.com/maps?q=19.0760,72.8777
 *   https://maps.google.com/?ll=19.0760,72.8777
 *   https://www.openstreetmap.org/?mlat=19.0760&mlon=72.8777#map=15/19.07/72.87
 *   ...!3d19.0760!4d72.8777 (Google "data" segment, the exact pin)
 * Short links (maps.app.goo.gl) can't be resolved offline: ask for the full link.
 */
export function parseMapPin(input: string): LatLng | null {
  const s = decodeURIComponent(input.trim());
  const num = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const plain = s.match(new RegExp(`^${num}\\s*,\\s*${num}$`));
  if (plain) return valid(+plain[1], +plain[2]);
  const pin = s.match(new RegExp(`!3d${num}!4d${num}`)); // exact place pin beats the viewport centre
  if (pin) return valid(+pin[1], +pin[2]);
  const osm = s.match(new RegExp(`[?&]mlat=${num}&mlon=${num}`));
  if (osm) return valid(+osm[1], +osm[2]);
  const q = s.match(new RegExp(`[?&](?:q|ll|query|center|destination)=${num},\\s*${num}`));
  if (q) return valid(+q[1], +q[2]);
  const at = s.match(new RegExp(`@${num},${num}`));
  if (at) return valid(+at[1], +at[2]);
  return null;
}

export function osmEmbedUrl({ lat, lng }: LatLng, delta = 0.01): string {
  const bbox = [lng - delta, lat - delta, lng + delta, lat + delta].map((n) => n.toFixed(6)).join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`;
}

export function googleMapsUrl({ lat, lng }: LatLng): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}
