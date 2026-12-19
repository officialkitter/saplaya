'use client';

import { useEffect, useState } from 'react';
import { currentOccasion, tanzaniaDay, type Occasion } from './occasions';

// One request per page load, shared by the ribbon and the logo.
let announced: Promise<unknown[]> | null = null;

function loadAnnounced() {
  if (announced) return announced;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  announced = apiUrl
    ? fetch(`${apiUrl}/occasions`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => (Array.isArray(body?.occasions) ? body.occasions : []))
      .catch(() => [])
    : Promise.resolve([]);
  return announced;
}

/** Today's holiday or announced special day in Tanzania, or null. */
export function useOccasion() {
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  useEffect(() => {
    const day = tanzaniaDay();
    setOccasion(currentOccasion(day, []));
    let live = true;
    loadAnnounced().then((list) => { if (live) setOccasion(currentOccasion(day, list)); });
    return () => { live = false; };
  }, []);
  return occasion;
}
