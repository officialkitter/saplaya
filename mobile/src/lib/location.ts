import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { STORE } from './delivery';
import { API_URL } from './supabase';
import { UserFacingError } from './user-facing-error';

export type Place = { lat: number; lng: number; label: string; approximate: boolean };

const FALLBACK: Place = { lat: STORE.lat + 0.018, lng: STORE.lng, label: 'Choose your location', approximate: true };
/** True until the shopper picks a delivery place or the phone finds one. */
export const isPlaceUnset = (place: Place) => place.approximate && place.label === FALLBACK.label && place.lat === FALLBACK.lat && place.lng === FALLBACK.lng;
const STORAGE_KEY = 'saplaya-delivery-place';
const GENERIC_LOCATION_NAME = /(^|,\s*)(unnamed(?: road| street)?|unknown(?: location)?|your location|current area)(?=$|,\s*)/i;

type DeliveryContextValue = {
  place: Place;
  setPlace: (place: Place) => Promise<void>;
  useCurrentLocation: () => Promise<Place>;
};

const DeliveryContext = createContext<DeliveryContextValue | null>(null);

function usableArea(value: string | null | undefined): string | null {
  const name = value?.trim().replace(/\s+/g, ' ');
  return name && !GENERIC_LOCATION_NAME.test(name) ? name : null;
}

async function readAreaLabel(lat: number, lng: number): Promise<string> {
  try {
    const [address] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    const areas = [address?.district, address?.subregion, address?.city, address?.region]
      .map(usableArea)
      .filter((name): name is string => name !== null);
    const uniqueAreas = areas.filter((area, index) =>
      areas.findIndex((candidate) => candidate.toLocaleLowerCase() === area.toLocaleLowerCase()) === index
    );
    if (uniqueAreas.length > 0) return uniqueAreas.slice(0, 2).join(', ');

    const landmark = usableArea(address?.name);
    const street = usableArea(address?.street);
    return [landmark, street].filter((part): part is string => part !== null).join(', ') || 'Current area';
  } catch (error) {
    // Phones without Google services (and the web build) cannot name places: ask the server.
    console.warn('Could not resolve the delivery area on this device:', error);
    return (await serverAreaLabel(lat, lng)) ?? 'Current area';
  }
}

async function serverAreaLabel(lat: number, lng: number): Promise<string | null> {
  try {
    const response = await within(fetch(`${API_URL}/location/reverse-geocode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lng }),
    }), 7000);
    if (!response.ok) return null;
    const result = await response.json() as { place_name?: unknown };
    return typeof result.place_name === 'string' ? usableArea(result.place_name) : null;
  } catch {
    return null;
  }
}

/** Why a position could not be read, so the screen can offer the right way forward. */
export class LocationProblem extends UserFacingError {
  constructor(readonly reason: 'denied' | 'blocked' | 'services_off' | 'unavailable', message: string) {
    super(message);
  }
}

/** Opens the phone's settings for Saplaya, where location access is allowed. */
export function openLocationSettings() {
  void Linking.openSettings().catch(() => {});
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

export type ShopperPin = { lat: number; lng: number; accuracy?: number };

/** Where this phone is right now: sent with every order so the team can reach the shopper. */
export async function readShopperPin(): Promise<ShopperPin> {
  const position = await readDevicePosition();
  const accuracy = position.coords.accuracy;
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    ...(typeof accuracy === 'number' && Number.isFinite(accuracy) ? { accuracy: Math.min(100_000, Math.round(accuracy)) } : {}),
  };
}

/**
 * Reads the phone's position without ever hanging: a quick network fix first, then GPS,
 * then the last known position. Phones without GPS, with location switched off or
 * indoors still get a place, or a clear reason and a way forward.
 */
async function readDevicePosition() {
  let permission = await Location.getForegroundPermissionsAsync();
  if (permission.status !== 'granted' && permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw permission.canAskAgain
      ? new LocationProblem('denied', 'Allow location access, or search your address instead.')
      : new LocationProblem('blocked', 'Location is blocked for Saplaya. Allow it in Settings, or search your address instead.');
  }

  if (Platform.OS !== 'web') {
    const servicesOn = await Location.hasServicesEnabledAsync().catch(() => true);
    if (!servicesOn) {
      // Android can switch location on from a system prompt; iPhone needs Settings.
      const turnedOn = Platform.OS === 'android'
        ? await Location.enableNetworkProviderAsync().then(() => true, () => false)
        : false;
      if (!turnedOn) throw new LocationProblem('services_off', 'Location is switched off on this phone. Turn it on, or search your address instead.');
    }
  }

  const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 }).catch(() => null);
  const position = await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 10_000)
    .catch(() => within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Lowest }), 8_000))
    .catch(() => lastKnown);
  if (!position) throw new LocationProblem('unavailable', 'Could not find your position. Move near a window and try again, or search your address.');

  return position;
}

async function readCurrentLocation(): Promise<Place> {
  const position = await readDevicePosition();
  const label = await readAreaLabel(position.coords.latitude, position.coords.longitude);
  const accuracy = position.coords.accuracy ?? Infinity;
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    label,
    // A rough fix (more than 1 km out) is marked, so checkout asks to confirm the address.
    approximate: accuracy > 1000,
  };
}

export function DeliveryProvider({ children }: { children: React.ReactNode }) {
  const [place, setPlaceState] = useState<Place>(FALLBACK);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY).then(async (saved) => {
      if (saved) {
        const storedPlace = JSON.parse(saved) as Place;
        if (typeof storedPlace.label !== 'string' || GENERIC_LOCATION_NAME.test(storedPlace.label.trim())) {
          storedPlace.label = await readAreaLabel(storedPlace.lat, storedPlace.lng);
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(storedPlace));
        }
        if (active) setPlaceState(storedPlace);
        return;
      }
      try {
        const current = await readCurrentLocation();
        if (active) {
          setPlaceState(current);
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(current));
        }
      } catch {
        if (active) setPlaceState(FALLBACK);
      }
    }).catch(() => {
      if (active) setPlaceState(FALLBACK);
    });
    return () => {
      active = false;
    };
  }, []);

  const setPlace = useCallback(async (nextPlace: Place) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextPlace));
    setPlaceState(nextPlace);
  }, []);

  const useCurrentLocation = useCallback(async () => {
    const current = await readCurrentLocation();
    await setPlace(current);
    return current;
  }, [setPlace]);

  const value = useMemo(() => ({ place, setPlace, useCurrentLocation }), [place, setPlace, useCurrentLocation]);
  return React.createElement(DeliveryContext.Provider, { value }, children);
}

export function useDeliveryPlace(): Place {
  const context = useContext(DeliveryContext);
  if (!context) throw new Error('useDeliveryPlace must be used within a DeliveryProvider.');
  return context.place;
}

export function useDeliveryActions() {
  const context = useContext(DeliveryContext);
  if (!context) throw new Error('useDeliveryActions must be used within a DeliveryProvider.');
  return { setPlace: context.setPlace, useCurrentLocation: context.useCurrentLocation };
}
