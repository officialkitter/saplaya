import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

/** Small on-device settings, shown as switches on the account screen. */
export type Prefs = { haptics: boolean; offline: boolean };
const KEY = 'saplaya.prefs';
let current: Prefs = { haptics: true, offline: true };
const listeners = new Set<(value: Prefs) => void>();

AsyncStorage.getItem(KEY)
  .then((raw) => { if (raw) { current = { ...current, ...JSON.parse(raw) }; listeners.forEach((listener) => listener(current)); } })
  .catch(() => {});

export const pref = <K extends keyof Prefs>(key: K): Prefs[K] => current[key];

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  current = { ...current, [key]: value };
  listeners.forEach((listener) => listener(current));
  AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
}

export function usePrefs() {
  const [value, setValue] = useState(current);
  useEffect(() => {
    listeners.add(setValue);
    setValue(current);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}
