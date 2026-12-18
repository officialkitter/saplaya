import { sessionCookieDomain } from './session-cookie';

/**
 * Small cookie helpers for state that must follow the customer between www.saplaya.org and
 * app.saplaya.org (localStorage is per-subdomain). Only used on real saplaya.org hosts; local
 * and preview hosts keep using localStorage.
 */
const CHUNK = 3000;
const MAX_CHUNKS = 4;

export function sharedCookieDomain() {
  return typeof window === 'undefined' ? undefined : sessionCookieDomain(window.location.host);
}

export function encodeCookieValue(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeCookieValue(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function chunkValue(encoded: string) {
  const chunks: string[] = [];
  for (let index = 0; index < encoded.length; index += CHUNK) chunks.push(encoded.slice(index, index + CHUNK));
  return chunks;
}

function readRaw(name: string) {
  const prefix = `${name}=`;
  return document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length) ?? null;
}

function writeRaw(name: string, value: string, maxAgeSeconds: number, domain: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${value}; Path=/; Domain=${domain}; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

export function readSharedCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts: string[] = [];
  for (let index = 0; index < MAX_CHUNKS; index += 1) {
    const part = readRaw(`${name}.${index}`);
    if (part === null) break;
    parts.push(part);
  }
  if (!parts.length) return null;
  try {
    return decodeCookieValue(parts.join(''));
  } catch {
    return null;
  }
}

/** Returns false when the value is too large or there is no shared domain. */
export function writeSharedCookie(name: string, value: string, maxAgeSeconds: number) {
  const domain = sharedCookieDomain();
  if (!domain) return false;
  const chunks = chunkValue(encodeCookieValue(value));
  if (chunks.length > MAX_CHUNKS) return false;
  chunks.forEach((chunk, index) => writeRaw(`${name}.${index}`, chunk, maxAgeSeconds, domain));
  for (let index = chunks.length; index < MAX_CHUNKS; index += 1) {
    if (readRaw(`${name}.${index}`) !== null) writeRaw(`${name}.${index}`, '', 0, domain);
  }
  return true;
}

export function removeSharedCookie(name: string) {
  const domain = sharedCookieDomain();
  if (!domain || typeof document === 'undefined') return;
  for (let index = 0; index < MAX_CHUNKS; index += 1) {
    if (readRaw(`${name}.${index}`) !== null) writeRaw(`${name}.${index}`, '', 0, domain);
  }
}

/**
 * Supabase auth storage for the guest session: shared cookie on saplaya.org, localStorage elsewhere.
 * Existing localStorage sessions are moved into the cookie once so current guests keep their orders.
 */
export const guestSessionStorage = {
  getItem(key: string): string | null {
    if (!sharedCookieDomain()) return window.localStorage.getItem(key);
    const shared = readSharedCookie(key);
    if (shared !== null) return shared;
    const legacy = window.localStorage.getItem(key);
    if (legacy !== null && writeSharedCookie(key, legacy, 60 * 60 * 24 * 365)) window.localStorage.removeItem(key);
    return legacy;
  },
  setItem(key: string, value: string) {
    if (sharedCookieDomain() && writeSharedCookie(key, value, 60 * 60 * 24 * 365)) {
      window.localStorage.removeItem(key);
      return;
    }
    // Too large for the cookie: drop any older cookie copy so it cannot shadow the new value.
    removeSharedCookie(key);
    window.localStorage.setItem(key, value);
  },
  removeItem(key: string) {
    removeSharedCookie(key);
    window.localStorage.removeItem(key);
  },
};

/** Compact basket mirror: product ids, quantities and (optionally) the chosen package. */
export type BasketMirrorLine = [string, number] | [string, number, string];
export type BasketMirror = { v: 1; at: number; mode: 'retail' | 'wholesale' | 'mixed'; lines: BasketMirrorLine[] };

export function parseBasketMirror(raw: string | null): BasketMirror | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<BasketMirror>;
    if (value.v !== 1 || typeof value.at !== 'number' || !Array.isArray(value.lines)) return null;
    const lines = value.lines.filter((line): line is BasketMirrorLine => Array.isArray(line) && typeof line[0] === 'string'
      && typeof line[1] === 'number' && Number.isFinite(line[1]) && line[1] > 0 && line[1] <= 10000
      && (line.length === 2 || (line.length === 3 && typeof line[2] === 'string')));
    return { v: 1, at: value.at, mode: value.mode === 'wholesale' || value.mode === 'mixed' ? value.mode : 'retail', lines: lines.slice(0, 60) };
  } catch {
    return null;
  }
}
