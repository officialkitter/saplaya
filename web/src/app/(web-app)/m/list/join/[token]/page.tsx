import type { Metadata } from 'next';
import { JoinList } from '@/components/web-app/JoinList';

export const metadata: Metadata = { title: 'Shared list', robots: { index: false, follow: false } };

export default async function JoinListPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <JoinList token={token} />;
}
