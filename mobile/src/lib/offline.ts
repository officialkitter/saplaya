import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';
import { pref } from './prefs';

/**
 * Offline support: the last good copy of each screen's data is kept on the phone, so the app opens
 * and browses with no signal. Anything that needs the server (paying, placing an order) waits.
 */
const PREFIX = 'saplaya.offline.';
const INDEX = `${PREFIX}index`;
const LIMIT = 60;

let online = true;
const listeners = new Set<(value: boolean) => void>();
function setOnline(value: boolean) {
  if (value === online) return;
  online = value;
  listeners.forEach((listener) => listener(value));
}

NetInfo.addEventListener((state) => {
  // isInternetReachable is null while unknown; only trust a clear "no".
  setOnline(state.isConnected !== false && state.isInternetReachable !== false);
});

export const isOnline = () => online;
export function markOnline() { setOnline(true); }
export function markOffline() { setOnline(false); }

export function useOnline() {
  const [value, setValue] = useState(online);
  useEffect(() => {
    listeners.add(setValue);
    setValue(online);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}

async function remember(key: string) {
  try {
    const raw = await AsyncStorage.getItem(INDEX);
    const keys: string[] = raw ? JSON.parse(raw) : [];
    const next = [key, ...keys.filter((item) => item !== key)];
    const drop = next.splice(LIMIT);
    await AsyncStorage.setItem(INDEX, JSON.stringify(next));
    if (drop.length) await AsyncStorage.multiRemove(drop.map((item) => PREFIX + item));
  } catch { /* storage full or unavailable */ }
}

export async function saveCopy(key: string, value: unknown) {
  if (!pref('offline')) return;
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
    await remember(key);
  } catch { /* the app still works, just without this copy */ }
}

export async function savedCopy<T>(key: string): Promise<{ at: number; value: T } | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function forgetCopy(key: string) {
  try { await AsyncStorage.removeItem(PREFIX + key); } catch { /* nothing to forget */ }
}

/** Removes every saved page, for the "Keep pages for offline" switch. */
export async function forgetAllCopies() {
  try {
    const raw = await AsyncStorage.getItem(INDEX);
    const keys: string[] = raw ? JSON.parse(raw) : [];
    await AsyncStorage.multiRemove([INDEX, ...keys.map((item) => PREFIX + item)]);
  } catch { /* nothing to forget */ }
}

/** A network failure (no signal, timeout), as opposed to the server answering "no". */
export function isNetworkFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /network|timed out|timeout|fetch|abort|connection|offline/i.test(message);
}

/**
 * Network first; with no signal, the last saved copy. Throws only when there is neither.
 */
export async function withSavedCopy<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const value = await load();
    markOnline();
    void saveCopy(key, value);
    return value;
  } catch (error) {
    if (!isNetworkFailure(error)) throw error;
    const copy = await savedCopy<T>(key);
    if (!copy) throw error;
    markOffline();
    return copy.value;
  }
}
