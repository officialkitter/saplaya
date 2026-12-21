'use client';

import { ExternalLink, MapPin, Navigation, TicketPercent } from 'lucide-react';
import { useGlobalMarket } from '@/lib/global-market';
import { mapLink } from '@/lib/shopper-location';
import type { SupplierOrder } from '@/lib/types';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Where the order goes, where the shopper was when they ordered, and any promo on it. */
export function OrderPlaces({ order }: { order: SupplierOrder }) {
  const market = useGlobalMarket();
  const apart = order.destination && order.shopperPin
    ? haversineKm(order.destination.lat, order.destination.lng, order.shopperPin.lat, order.shopperPin.lng)
    : null;
  return (
    <section aria-label="Order locations" className="grid gap-3 rounded-3xl bg-white p-4 shadow-soft">
      <div className="grid gap-2 min-[480px]:grid-cols-2">
        <Place
          icon={<MapPin size={18} aria-hidden />}
          title="Delivering to"
          tone="bg-leaf text-white"
          pin={order.destination ?? null}
          detail={order.area}
          empty="No map pin on this order"
        />
        <Place
          icon={<Navigation size={18} aria-hidden />}
          title="Ordered from"
          tone="bg-sun text-ink"
          pin={order.shopperPin ?? null}
          detail={order.shopperPin?.accuracy ? `Within about ${Math.round(order.shopperPin.accuracy)} m` : 'Shopper device'}
          empty={order.priceChannel === 'office' ? 'Placed by the team' : 'Not recorded (older order)'}
        />
      </div>
      {apart !== null && (
        <p className="text-sm text-ink-soft">
          {apart < 0.3 ? 'The shopper ordered from the delivery address.' : `The shopper was ${apart.toFixed(1)} km from the delivery address${order.priceChannel === 'online' ? ', likely ordering for someone else' : ''}.`}
        </p>
      )}
      {(order.discount ?? 0) > 0 && (
        <p className="flex items-center gap-2 rounded-2xl bg-leaf-soft p-3 text-sm font-bold text-leaf-deep">
          <TicketPercent size={17} aria-hidden /> Promo {order.promoCode}: {market.formatPrice(order.discount ?? 0)} off this order
        </p>
      )}
    </section>
  );
}

function Place({ icon, title, tone, pin, detail, empty }: {
  icon: React.ReactNode; title: string; tone: string; pin: { lat: number; lng: number } | null; detail: string; empty: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-[#F6F8F3] p-3">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${tone}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-extrabold uppercase tracking-wide text-ink-mute">{title}</span>
        {pin ? (
          <>
            <span className="block truncate text-sm font-bold">{detail}</span>
            <a href={mapLink(pin)} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs font-extrabold text-leaf-deep hover:underline">
              {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)} <ExternalLink size={12} aria-hidden />
            </a>
          </>
        ) : <span className="block text-sm text-ink-mute">{empty}</span>}
      </span>
    </div>
  );
}
