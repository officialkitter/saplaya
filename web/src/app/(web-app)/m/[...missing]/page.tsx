import { notFound } from 'next/navigation';

/** Unknown Market paths render the Market 404 (m/not-found.tsx) inside the Market layout. */
export default function MissingMarketPage() {
  notFound();
}
