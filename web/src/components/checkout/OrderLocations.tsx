'use client';

import { Check, Loader2, LocateFixed, MapPin, Navigation, RotateCw } from 'lucide-react';
import type { ShopperLocationState } from '@/lib/shopper-location';

/**
 * The two places every order needs: where it goes, and where the shopper is now. Both must be
 * read before the order button works, so the team can reach the person who ordered and the door.
 */
export function OrderLocations({ destination, placeName, shopper, onAsk, forSomeoneElse }: {
  destination: { lat: number; lng: number } | null;
  placeName: string | null;
  shopper: ShopperLocationState;
  onAsk: () => void;
  forSomeoneElse: boolean;
}) {
  const ready = shopper.status === 'ready';
  return (
    <section aria-label="Order locations" className="rounded-2xl border border-line bg-white p-4 shadow-soft">
      <h2 className="font-display text-lg font-extrabold">Locations</h2>
      <p className="mt-0.5 text-sm text-ink-soft">
        {forSomeoneElse
          ? 'We record where the order goes and where you are now, so we can reach you and the person receiving it.'
          : 'We record where the order goes and where you are now, so we can reach you if anything changes.'}
      </p>
      <ul className="mt-3 grid gap-2">
        <li className={`flex items-start gap-3 rounded-xl p-3 ${destination ? 'bg-leaf-soft' : 'bg-red-50'}`}>
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${destination ? 'bg-leaf text-white' : 'bg-red-600 text-white'}`}><MapPin size={18} aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-extrabold uppercase tracking-wide text-ink-mute">Delivering to</span>
            <span className="block truncate text-sm font-bold text-ink">
              {destination ? placeName || `${destination.lat.toFixed(5)}, ${destination.lng.toFixed(5)}` : 'Set the delivery location above'}
            </span>
          </span>
          {destination && <Check size={18} aria-label="Set" className="mt-2 shrink-0 text-leaf-deep" />}
        </li>
        <li className={`flex items-start gap-3 rounded-xl p-3 ${ready ? 'bg-leaf-soft' : shopper.status === 'asking' || shopper.status === 'idle' ? 'bg-sun/20' : 'bg-red-50'}`}>
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${ready ? 'bg-leaf text-white' : shopper.status === 'asking' || shopper.status === 'idle' ? 'bg-sun text-ink' : 'bg-red-600 text-white'}`}>
            {shopper.status === 'asking' ? <Loader2 size={18} aria-hidden className="animate-spin" /> : <Navigation size={18} aria-hidden />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-extrabold uppercase tracking-wide text-ink-mute">You are here</span>
            <span aria-live="polite" className="block text-sm font-bold text-ink">
              {ready ? `Location read${shopper.pin.accuracy ? `, within about ${shopper.pin.accuracy} m` : ''}`
                : shopper.status === 'asking' ? 'Reading your location...'
                  : shopper.status === 'idle' ? 'Allow location to continue'
                    : 'message' in shopper ? shopper.message : ''}
            </span>
          </span>
          {ready ? <Check size={18} aria-label="Read" className="mt-2 shrink-0 text-leaf-deep" /> : shopper.status !== 'asking' && (
            <button type="button" onClick={onAsk} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-leaf px-3 text-sm font-extrabold text-white transition hover:bg-leaf-deep">
              {shopper.status === 'idle' ? <LocateFixed size={15} aria-hidden /> : <RotateCw size={15} aria-hidden />}
              {shopper.status === 'idle' ? 'Allow' : 'Try again'}
            </button>
          )}
        </li>
      </ul>
    </section>
  );
}
