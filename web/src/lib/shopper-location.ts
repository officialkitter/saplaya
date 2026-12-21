'use client';

import { useCallback, useEffect, useState } from 'react';

export type ShopperPin = { lat: number; lng: number; accuracy?: number };
export type ShopperLocationState =
  | { status: 'idle' | 'asking' }
  | { status: 'ready'; pin: ShopperPin }
  | { status: 'denied' | 'unavailable'; message: string };

/**
 * Where the shopper's device is when they order. Required before an order is placed, so the
 * team can reach the person who ordered as well as the delivery address.
 */
export function useShopperLocation(autoAsk = true) {
  const [state, setState] = useState<ShopperLocationState>({ status: 'idle' });
  const ask = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState({ status: 'unavailable', message: 'This browser cannot share a location. Try another browser or the Saplaya app.' });
      return;
    }
    setState({ status: 'asking' });
    navigator.geolocation.getCurrentPosition(
      (position) => setState({
        status: 'ready',
        pin: { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: Math.round(position.coords.accuracy) },
      }),
      (error) => setState(error.code === error.PERMISSION_DENIED
        ? { status: 'denied', message: 'Location is blocked. Allow it for saplaya.org in your browser settings, then tap Try again.' }
        : { status: 'unavailable', message: 'We could not read your location. Check that location is on, then tap Try again.' }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 120_000 },
    );
  }, []);
  useEffect(() => {
    if (autoAsk) ask();
  }, [autoAsk, ask]);
  return { state, ask, pin: state.status === 'ready' ? state.pin : null };
}

export const mapLink = (pin: { lat: number; lng: number }) => `https://www.google.com/maps?q=${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}`;
