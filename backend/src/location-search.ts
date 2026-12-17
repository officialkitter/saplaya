import { Router } from 'express';
import { z } from 'zod';

export const locationSearchRouter = Router();

const searchSchema = z.object({ query: z.string().trim().min(3).max(250) });
const geocodingSchema = z.object({
  status: z.string(),
  results: z.array(z.object({
    place_id: z.string(),
    formatted_address: z.string(),
    partial_match: z.boolean().optional(),
    geometry: z.object({
      location: z.object({
        lat: z.number().finite().min(-90).max(90),
        lng: z.number().finite().min(-180).max(180),
      }),
    }),
  })),
});

type Place = { id: string; label: string; lat: number; lng: number; partial_match: boolean };

const osmSchema = z.array(z.object({
  place_id: z.union([z.number(), z.string()]),
  display_name: z.string(),
  lat: z.string(),
  lon: z.string(),
  importance: z.number().optional(),
}));

let lastOsmCall = 0;
/**
 * OpenStreetMap search, used when Google has no answer (common for informal addresses) or
 * is unavailable. Its policy allows about one request a second, so calls are spaced out.
 */
async function searchOpenStreetMap(query: string): Promise<Place[] | null> {
  const wait = lastOsmCall + 1100 - Date.now();
  if (wait > 3000) return null;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastOsmCall = Date.now();
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '5');
    const response = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'SaplayaAddressSearch/1.0', 'Accept-Language': 'en' } });
    if (!response.ok) return null;
    const parsed = osmSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    return parsed.data.flatMap((place) => {
      const lat = Number(place.lat);
      const lng = Number(place.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return [];
      // OpenStreetMap does not say how exact a match is, so its places count as nearest matches.
      return [{ id: `osm-${place.place_id}`, label: place.display_name, lat, lng, partial_match: true }];
    });
  } catch (error) {
    console.error('OpenStreetMap address search failed:', error instanceof Error ? error.name : 'Unknown error');
    return null;
  }
}

async function searchGoogle(query: string, key: string): Promise<Place[]> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', query);
  url.searchParams.set('key', key);
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`Address search returned HTTP ${response.status}.`);
  const result = geocodingSchema.parse(await response.json());
  if (result.status === 'ZERO_RESULTS') return [];
  if (result.status !== 'OK') throw new Error(`Address search returned ${result.status}.`);
  return result.results.slice(0, 5).map((place) => ({
    id: place.place_id,
    label: place.formatted_address,
    lat: place.geometry.location.lat,
    lng: place.geometry.location.lng,
    partial_match: place.partial_match ?? false,
  }));
}

locationSearchRouter.post('/location/search', async (req, res) => {
  const parsed = searchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter an address with at least three characters.' });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  let googleFailed = !key;
  if (key) {
    try {
      const places = await searchGoogle(parsed.data.query, key);
      if (places.length) return res.json({ places });
    } catch (error) {
      googleFailed = true;
      console.error('Could not search delivery addresses with Google:', error instanceof Error ? error.message : 'Unknown error');
    }
  }
  // Google found nothing or is down: try OpenStreetMap before giving up.
  const fallback = await searchOpenStreetMap(parsed.data.query);
  if (fallback?.length) return res.json({ places: fallback });
  if (googleFailed && fallback === null) {
    return res.status(503).json({ error: key ? 'Address search is temporarily unavailable. Try again or use GPS.' : 'Address search is not configured. Use GPS or a saved address.' });
  }
  return res.json({ places: [] });
});
