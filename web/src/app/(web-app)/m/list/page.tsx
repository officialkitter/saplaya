import type { Metadata } from 'next';
import { ListsView } from '@/components/web-app/ListsView';

export const metadata: Metadata = { title: 'My List' };

type Props = { searchParams: Promise<{ list?: string }> };

export default async function MyListPage({ searchParams }: Props) {
  const { list } = await searchParams;
  return (
    <div style={{ ['--font-hand' as string]: "'Caveat'" }}>
      {/* Handwriting for the list itself, loaded only on this page. */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Caveat:wght@500;700&display=swap" precedence="default" />
      <ListsView initialListId={list ?? null} />
    </div>
  );
}
