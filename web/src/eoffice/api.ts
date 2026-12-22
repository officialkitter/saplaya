'use client';

/**
 * eOffice API client with an offline layer:
 * - every successful read is kept in IndexedDB, so the last known list still opens with no signal;
 * - market prices, "bought" ticks and status changes made offline wait in an outbox and are sent,
 *   in order, as soon as the phone is back online.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSupabase } from '@/lib/supabase';

export type Perm = 'eoffice.intake' | 'eoffice.procure' | 'eoffice.approve' | 'eoffice.dispatch' | 'eoffice.ledger' | 'eoffice.manage';
/** A mall: one of Saplaya's market offices, placed on the platform's country / region / district. */
export type Hub = {
  id: string; code: string; name: string; region_name: string; morning_cutoff: string; margin_floor_pct: number;
  default_delivery_fee: number; market_zones: Record<string, string>; active: boolean;
  country_code?: string; region_code?: string | null; district_name?: string | null;
  address?: string | null; phone?: string | null; latitude?: number | null; longitude?: number | null;
};
export type Mall = Hub;
export type Me = {
  name: string; role: string; email?: string | null; department?: string | null; job_title?: string | null; job_description?: string | null;
  perms: Perm[]; hubs: Hub[]; malls?: Mall[]; all_malls?: Mall[];
  primary_mall_id?: string | null; primary_source?: 'saved' | 'assigned'; idle_minutes?: number;
  scope?: { mode: 'global' | 'restricted'; areas: string[] };
  today: string; intake_ready: boolean;
};

/** Distance in km between two points (haversine). */
export function km(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** The mall nearest to a point, among those that have a location. */
export function nearestMall(malls: Mall[], point: { latitude: number; longitude: number }) {
  let best: { mall: Mall; distance: number } | null = null;
  for (const mall of malls) {
    if (mall.latitude == null || mall.longitude == null) continue;
    const distance = km(point, { latitude: mall.latitude, longitude: mall.longitude });
    if (!best || distance < best.distance) best = { mall, distance };
  }
  return best;
}

/** The device position, or null when it is refused, unavailable or slow. */
export function devicePosition(timeout = 10_000): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout, maximumAge: 10 * 60_000 },
    );
  });
}

/** Downloads rows as a CSV file that opens cleanly in Excel. */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    const text = value === null || value === undefined ? '' : String(value);
    // Formula-looking text is prefixed so a spreadsheet never runs it.
    const safe = /^[=+\-@]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class OfflineError extends Error {
  constructor() { super('No connection. Showing what was saved on this phone.'); }
}
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const API = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, 'Sign in to continue.');
  let member: string | null = null;
  try { member = window.localStorage.getItem('saplaya.team.member'); } catch { /* private mode */ }
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: init.method ?? 'GET',
      signal: init.signal ?? AbortSignal.timeout(init.method && init.method !== 'GET' ? 60_000 : 20_000),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(member ? { 'x-saplaya-team-member': member } : {}),
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError' && init.signal?.aborted) throw error;
    throw new OfflineError();
  }
  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) {
    // eOffice messages are written for staff; anything unexpected gets a plain fallback.
    const message = response.status < 500 && typeof body.error === 'string' ? body.error : 'The office could not finish this. Try again.';
    throw new ApiError(response.status, message);
  }
  return body as T;
}

// ---------- IndexedDB ----------

const DB_NAME = 'saplaya-eoffice';
let dbPromise: Promise<IDBDatabase> | null = null;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('cache');
      request.result.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function store<T>(name: 'cache' | 'outbox', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>) {
  const database = await db();
  return new Promise<T>((resolve, reject) => {
    const request = work(database.transaction(name, mode).objectStore(name));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Reads from the API; falls back to the copy saved on this phone when offline. */
export async function cachedGet<T>(path: string): Promise<{ data: T; stale: boolean; savedAt?: number }> {
  try {
    const data = await api<T>(path);
    store('cache', 'readwrite', (s) => s.put({ data, savedAt: Date.now() }, path)).catch(() => {});
    return { data, stale: false };
  } catch (error) {
    if (!(error instanceof OfflineError)) throw error;
    const saved = await store<{ data: T; savedAt: number } | undefined>('cache', 'readonly', (s) => s.get(path)).catch(() => undefined);
    if (!saved) throw error;
    return { data: saved.data, stale: true, savedAt: saved.savedAt };
  }
}

export function useCached<T>(path: string | null, refreshKey = 0) {
  const [state, setState] = useState<{ data?: T; stale?: boolean; savedAt?: number; error?: string; loading: boolean }>({ loading: Boolean(path) });
  useEffect(() => {
    if (!path) { setState({ loading: false }); return; }
    let live = true;
    setState((current) => ({ ...current, loading: true, error: undefined }));
    cachedGet<T>(path)
      .then((result) => { if (live) setState({ ...result, loading: false }); })
      .catch((error: Error) => { if (live) setState({ loading: false, error: error.message }); });
    return () => { live = false; };
  }, [path, refreshKey]);
  return state;
}

// ---------- Outbox ----------

export type OutboxItem = { id?: number; label: string; path: string; method: string; body: unknown; at: number };
type OutboxState = { pending: number; failed: string[] };
let outboxState: OutboxState = { pending: 0, failed: [] };
const listeners = new Set<() => void>();
const emit = (next: Partial<OutboxState>) => { outboxState = { ...outboxState, ...next }; listeners.forEach((listener) => listener()); };

async function countOutbox() {
  emit({ pending: await store<number>('outbox', 'readonly', (s) => s.count()).catch(() => 0) });
}

/** Sends now if possible; otherwise keeps it for later. Returns true when it was sent. */
export async function send<T>(label: string, path: string, method: string, body: unknown): Promise<{ sent: true; data: T } | { sent: false }> {
  try {
    return { sent: true, data: await api<T>(path, { method, body }) };
  } catch (error) {
    if (!(error instanceof OfflineError)) throw error;
    await store('outbox', 'readwrite', (s) => s.add({ label, path, method, body, at: Date.now() } satisfies OutboxItem));
    await countOutbox();
    return { sent: false };
  }
}

let flushing = false;
export async function flushOutbox() {
  if (flushing) return;
  flushing = true;
  const failed: string[] = [];
  try {
    const items = await store<OutboxItem[]>('outbox', 'readonly', (s) => s.getAll());
    for (const item of items) {
      try {
        await api(item.path, { method: item.method, body: item.body });
      } catch (error) {
        if (error instanceof OfflineError) break;
        // The office refused it (for example the run was already closed): tell the person, drop it.
        failed.push(`${item.label}: ${(error as Error).message}`);
      }
      await store('outbox', 'readwrite', (s) => s.delete(item.id!));
    }
  } finally {
    flushing = false;
    await countOutbox();
    if (failed.length) emit({ failed: [...outboxState.failed, ...failed] });
  }
}

export function useOutbox() {
  const state = useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => outboxState,
    () => outboxState,
  );
  return { ...state, dismiss: () => emit({ failed: [] }) };
}

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) flushOutbox().catch(() => {});
    };
    update();
    countOutbox().catch(() => {});
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const timer = window.setInterval(() => { if (navigator.onLine) flushOutbox().catch(() => {}); }, 30_000);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.clearInterval(timer);
    };
  }, []);
  return online;
}

export const tzs = (value: number | null | undefined) => (value === null || value === undefined ? '-' : `TZS ${Math.round(value).toLocaleString('en-US')}`);
export const qtyText = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''));

/** Forgets everything this device saved for offline use (the outbox is kept). */
export async function clearCache() {
  await store('cache', 'readwrite', (s) => s.clear());
}
