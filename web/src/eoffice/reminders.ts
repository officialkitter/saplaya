'use client';

import { useCallback, useEffect, useState } from 'react';
import type { JobProfile } from './job';

/** Reminders that keep an employee on top of their job. Timed in Tanzania time; each fires once a day. */
export type Reminder = { id: string; title: string; body: string };
const SEEN_KEY = 'saplaya.eoffice.reminders.seen';
export const REMINDERS_OFF_KEY = 'saplaya.eoffice.reminders.off';
export const REPORT_DONE_KEY = 'saplaya.eoffice.report-prepared';

function local(date: Date) {
  const shifted = new Date(date.getTime() + 3 * 3_600_000);
  return { day: shifted.toISOString().slice(0, 10), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(), weekday: shifted.getUTCDay(), date: shifted.getUTCDate(), month: shifted.getUTCMonth(), year: shifted.getUTCFullYear() };
}

/** The reminder due now, if any (at most two hours late, so opening the office at night is quiet). */
export function dueReminder(now: Date, profile: JobProfile, seen: string[], reportDoneDay: string | null): Reminder | null {
  const t = local(now);
  const lastOfMonth = new Date(Date.UTC(t.year, t.month + 1, 0)).getUTCDate() === t.date;
  const first = profile.duties[0];
  const plan: (Reminder & { at: number; when?: boolean })[] = [
    { id: 'start', at: 8 * 60, title: 'Good morning', body: first ? `Start with your checklist. First on your list: ${first}.` : 'Start with your checklist in My work.' },
    { id: 'midday', at: 13 * 60, title: 'Midday check', body: 'Look at your checklist and write a quick note on what you have done so far.' },
    { id: 'report', at: 17 * 60, title: 'Your daily report', body: 'Write your last notes and prepare your daily report for your supervisor.', when: reportDoneDay !== t.day },
    { id: 'weekly', at: 16 * 60, title: 'Weekly report', body: 'It is Saturday: prepare your weekly report in My work.', when: t.weekday === 6 },
    { id: 'monthly', at: 15 * 60, title: 'Monthly report', body: 'It is the last day of the month: prepare your monthly report in My work.', when: lastOfMonth },
  ];
  const due = plan
    .filter((item) => item.when !== false && t.minutes >= item.at && t.minutes < item.at + 120 && !seen.includes(`${t.day}:${item.id}`))
    .sort((a, b) => b.at - a.at)[0];
  return due ? { id: `${t.day}:${due.id}`, title: due.title, body: due.body } : null;
}

function read<T>(key: string, fallback: T): T {
  try { const raw = window.localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw) as T; } catch { return fallback; }
}

export function useJobReminders(profile: JobProfile) {
  const [current, setCurrent] = useState<Reminder | null>(null);
  useEffect(() => {
    const check = () => {
      if (read<boolean>(REMINDERS_OFF_KEY, false)) return;
      const seen = read<string[]>(SEEN_KEY, []);
      const due = dueReminder(new Date(), profile, seen, read<string | null>(REPORT_DONE_KEY, null));
      if (!due) return;
      try { window.localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, due.id].slice(-40))); } catch { /* private mode */ }
      setCurrent(due);
      // The eOffice Android app shows it as a phone notification; browsers do when allowed.
      const bridge = (window as unknown as { ReactNativeWebView?: { postMessage: (data: string) => void } }).ReactNativeWebView;
      if (bridge) bridge.postMessage(JSON.stringify({ type: 'notify', title: due.title, body: due.body, tab: 'work' }));
      else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { new Notification(due.title, { body: due.body, icon: '/saplaya-icon.png', tag: due.id }); } catch { /* some phones need a service worker */ }
      }
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [profile]);
  const dismiss = useCallback(() => setCurrent(null), []);
  return { current, dismiss };
}
