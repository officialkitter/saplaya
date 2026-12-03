import type { Metadata } from 'next';
import { AccountView } from '@/components/web-app/AccountView';

export const metadata: Metadata = { title: 'My account', robots: { index: false, follow: false } };

export default function AccountPage() {
  return <AccountView />;
}
