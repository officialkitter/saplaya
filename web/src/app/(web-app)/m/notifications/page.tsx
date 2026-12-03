import type { Metadata } from 'next';
import { NotificationsView } from '@/components/web-app/NotificationsView';

export const metadata: Metadata = { title: 'Notifications', robots: { index: false, follow: false } };

export default function NotificationsPage() {
  return <NotificationsView />;
}
