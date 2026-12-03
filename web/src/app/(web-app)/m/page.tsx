import type { Metadata } from 'next';
import { MarketHome } from '@/components/web-app/MarketHome';

export const metadata: Metadata = { title: 'Home' };

export default function MarketHomePage() {
  return <MarketHome />;
}
