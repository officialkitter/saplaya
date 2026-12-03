import type { Metadata } from 'next';
import { NotificationSettings } from '@/components/market/NotificationSettings';

export const metadata: Metadata = { title: 'Notification settings', robots: { index: false, follow: false } };

export default function NotificationSettingsPage() {
  return <NotificationSettings />;
}
