'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCustomerSession } from './customer-session';

export type CustomerNotification = {
  id: string;
  type: string;
  category?: string | null;
  subject: string;
  body: string;
  link: string | null;
  read: boolean;
  created_at: string;
};

type NotificationsValue = {
  items: CustomerNotification[];
  unread: number;
  loading: boolean;
  enabled: boolean;
  refresh: () => void;
  markRead: (ids: string[] | 'all') => Promise<void>;
};

const NotificationsContext = createContext<NotificationsValue | null>(null);
const POLL_MS = 30_000;

async function meRequest<T>(token: string, path: string, body?: unknown): Promise<T> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('The storefront API is not configured.');
  const response = await fetch(`${apiUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Notification request failed (${response.status}).`);
  return response.json() as Promise<T>;
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { status, getIdToken } = useCustomerSession();
  const enabled = status === 'signed_in';
  const [items, setItems] = useState<CustomerNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setUnread(0);
      return;
    }
    let active = true;
    const load = async () => {
      const token = await getIdToken();
      if (!token || !active) return;
      setLoading(true);
      try {
        const result = await meRequest<{ items: CustomerNotification[]; unread: number }>(token, '/me/notifications?limit=20');
        if (active) {
          setItems(result.items);
          setUnread(result.unread);
        }
      } catch (error) {
        // The bell is non-critical: keep the last known state.
        console.error('Could not load notifications:', error instanceof Error ? error.message : error);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, getIdToken, tick]);

  const markRead = useCallback(async (ids: string[] | 'all') => {
    const token = await getIdToken();
    if (!token) return;
    setItems((current) => current.map((item) => (ids === 'all' || ids.includes(item.id) ? { ...item, read: true } : item)));
    setUnread((current) => (ids === 'all' ? 0 : Math.max(0, current - ids.length)));
    try {
      await meRequest(token, '/me/notifications/read', { ids });
    } catch (error) {
      console.error('Could not mark notifications read:', error instanceof Error ? error.message : error);
      refresh();
    }
  }, [getIdToken, refresh]);

  const value = useMemo(() => ({ items, unread, loading, enabled, refresh, markRead }), [items, unread, loading, enabled, refresh, markRead]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotifications must be used within NotificationsProvider.');
  return context;
}

export { badgeCount } from './display';
