'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export type OrderAlert = { id: string; code: string; online: boolean; customer_name: string; total: number; created_at: string; by: string; first_time: boolean };

type Bridge = { postMessage: (message: string) => void };
const appBridge = () => (typeof window !== 'undefined' ? (window as unknown as { ReactNativeWebView?: Bridge }).ReactNativeWebView : undefined);

/** True inside the eOffice Android app, which shows phone notifications itself. */
export const inEofficeApp = () => Boolean(appBridge());

export function alertText(order: OrderAlert) {
  const who = order.first_time ? `New customer ${order.customer_name}` : order.customer_name;
  return {
    title: `${order.online ? 'New online order' : 'New order'} ${order.code}`,
    body: `${who} · TZS ${Math.round(order.total).toLocaleString('en-US')}`,
  };
}

function chime() {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const context = new AudioCtx();
    [880, 1320].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = 'sine';
      gain.gain.setValueAtTime(0.0001, context.currentTime + index * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + index * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.16 + 0.32);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + index * 0.16);
      oscillator.stop(context.currentTime + index * 0.16 + 0.34);
    });
    setTimeout(() => context.close().catch(() => {}), 900);
  } catch { /* sound is a nicety */ }
}

async function notifyDevice(order: OrderAlert) {
  const { title, body } = alertText(order);
  const bridge = appBridge();
  if (bridge) { bridge.postMessage(JSON.stringify({ type: 'notify', title, body, tab: 'quotes' })); return; }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker?.ready;
    if (registration) await registration.showNotification(title, { body, tag: order.id, icon: '/saplaya-round.png', badge: '/saplaya-round.png', data: { url: '/e-office?tab=quotes' } });
    else new Notification(title, { body, tag: order.id });
  } catch { /* the on-screen alert still shows */ }
}

/** Asks the office every 30 seconds for orders that arrived since the last look. */
export function useOrderAlerts(mallId: string | null) {
  const [alerts, setAlerts] = useState<OrderAlert[]>([]);
  const [fresh, setFresh] = useState<OrderAlert | null>(null);
  const [unread, setUnread] = useState(0);
  const since = useRef<string | null>(null);

  useEffect(() => {
    if (!mallId) return;
    let live = true;
    const key = `saplaya.eoffice.alerts.${mallId}`;
    try { since.current = window.localStorage.getItem(key) ?? new Date().toISOString(); } catch { since.current = new Date().toISOString(); }
    setAlerts([]); setUnread(0);
    const check = async () => {
      if (document.visibilityState === 'hidden' && !inEofficeApp()) return;
      try {
        const result = await api<{ now: string; orders: OrderAlert[] }>(`/eoffice/alerts?hub_id=${mallId}${since.current ? `&since=${encodeURIComponent(since.current)}` : ''}`);
        if (!live) return;
        const latest = result.orders.at(-1)?.created_at ?? since.current ?? result.now;
        since.current = latest;
        try { window.localStorage.setItem(key, latest); } catch { /* private mode */ }
        if (!result.orders.length) return;
        setAlerts((current) => [...result.orders.slice().reverse(), ...current].slice(0, 30));
        setUnread((count) => count + result.orders.length);
        setFresh(result.orders.at(-1)!);
        chime();
        navigator.vibrate?.([120, 60, 120]);
        for (const order of result.orders.slice(-3)) void notifyDevice(order);
      } catch { /* offline: try again next time */ }
    };
    void check();
    const timer = window.setInterval(check, 30_000);
    const wake = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', wake);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', wake); };
  }, [mallId]);

  useEffect(() => { if (!fresh) return; const timer = setTimeout(() => setFresh(null), 9000); return () => clearTimeout(timer); }, [fresh]);

  const canAsk = typeof window !== 'undefined' && !inEofficeApp() && typeof Notification !== 'undefined' && Notification.permission === 'default';
  const askPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.requestPermission();
  }, []);

  return { alerts, fresh, dismiss: () => setFresh(null), unread, markRead: () => setUnread(0), canAsk, askPermission };
}
