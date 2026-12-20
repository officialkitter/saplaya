/** A map pin. Tanzania sits well inside these limits; (0, 0) means "no pin" in older orders. */
export type Pin = { lat: number; lng: number };

export function validPin(lat: unknown, lng: unknown): Pin | null {
  const a = typeof lat === 'string' ? Number(lat) : lat;
  const b = typeof lng === 'string' ? Number(lng) : lng;
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  if (Math.abs(a) < 1e-6 && Math.abs(b) < 1e-6) return null;
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(b * 1e6) / 1e6 };
}

const PAIR = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/**
 * Reads a pin from what staff paste: "-6.1630, 35.7516", a Google Maps link
 * (…/@-6.16,35.75,17z, ?q=-6.16,35.75, !3d-6.16!4d35.75, ?ll=…) or an OpenStreetMap link (?mlat=&mlon=, #map=z/lat/lng).
 * Short links (maps.app.goo.gl) cannot be read without following them, so they return null.
 */
export function parsePin(input: string): Pin | null {
  const text = input.trim().slice(0, 2000);
  if (!text) return null;
  const decoded = (() => { try { return decodeURIComponent(text); } catch { return text; } })();
  const tries: RegExp[] = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
    /[?&]mlat=(-?\d+(?:\.\d+)?)&mlon=(-?\d+(?:\.\d+)?)/,
    /#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/,
    /geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  ];
  for (const pattern of tries) {
    const match = decoded.match(pattern);
    if (match) return validPin(match[1], match[2]);
  }
  if (/^[\s\d.,+-]+$/.test(decoded)) {
    const match = decoded.match(PAIR);
    if (match) return validPin(match[1], match[2]);
  }
  return null;
}
