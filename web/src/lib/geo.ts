/** Map maths for delivery guidance. Works from the phone's GPS alone, with no internet. */
export type Pin = { lat: number; lng: number };

const R = 6371000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Metres between two pins (great-circle). */
export function distanceM(a: Pin, b: Pin) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from a to b, 0 = north, clockwise, in degrees. */
export function bearingDeg(a: Pin, b: Pin) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassWord = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export function distanceText(m: number) {
  if (m < 1000) return `${Math.max(1, Math.round(m / 5) * 5)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export const pinText = (pin: Pin) => `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`;

/** Turn-by-turn in Google Maps (opens the app on phones). */
export function directionsUrl(pin: Pin, mode: 'driving' | 'two-wheeler' | 'walking' = 'driving') {
  return `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}&travelmode=${mode}`;
}

export const placeUrl = (pin: Pin) => `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`;

/** A map with the pin, embeddable without an API key. */
export const embedUrl = (pin: Pin, zoom = 17) => `https://maps.google.com/maps?q=${pin.lat},${pin.lng}&z=${zoom}&output=embed`;
