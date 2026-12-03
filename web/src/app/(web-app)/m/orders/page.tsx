import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrdersView } from '@/components/web-app/OrdersView';

export const metadata: Metadata = { title: 'Orders' };

export default function MarketOrdersPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl px-4 py-10"><div className="h-40 animate-pulse rounded-3xl bg-line" /></div>}>
      <OrdersView />
    </Suspense>
  );
}
