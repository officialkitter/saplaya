import type { Metadata } from 'next';
import { ListsView } from '@/components/web-app/ListsView';

export const metadata: Metadata = { title: 'My List' };

type Props = { searchParams: Promise<{ list?: string }> };

export default async function MyListPage({ searchParams }: Props) {
  const { list } = await searchParams;
  return <ListsView initialListId={list ?? null} />;
}
