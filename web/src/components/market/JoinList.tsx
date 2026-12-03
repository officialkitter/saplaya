'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ListChecks, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { accountRequest, publicRequest } from '@/lib/account-api';
import { useCustomerSession } from '@/lib/customer-session';
import { useLists } from '@/lib/lists';
import type { ShoppingList } from '@/lib/lists-model';
import { useMarketPath } from '@/lib/market-base';

/** Opening a share link: preview for everyone; signed-in customers join the list. */
export function JoinList({ token }: { token: string }) {
  const { status, getIdToken, openAuth } = useCustomerSession();
  const { refresh } = useLists();
  const marketPath = useMarketPath();
  const router = useRouter();
  const [preview, setPreview] = useState<{ list: ShoppingList; share_role: 'viewer' | 'editor' } | null>(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    void publicRequest<{ list: ShoppingList; share_role: 'viewer' | 'editor' }>(`/lists/shared/${encodeURIComponent(token)}`)
      .then(setPreview)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'This share link is not available.'));
  }, [token]);

  const join = async () => {
    setJoining(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) return openAuth('Log in to add this shared list to My List.');
      const { id } = await accountRequest<{ id: string }>(idToken, '/me/lists/join', { body: { token } });
      await refresh();
      router.replace(marketPath(`/list?list=${id}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not join this list.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold"><ListChecks aria-hidden className="text-leaf" /> Shared list</h1>
      {error && <p role="alert" className="mt-4 rounded-2xl bg-red-50 p-4 font-semibold text-red-800">{error} <Link href={marketPath('/list')} className="underline">Go to My List</Link></p>}
      {!preview && !error && <p role="status" className="mt-4 text-ink-soft">Loading…</p>}
      {preview && (
        <section className="mt-5 rounded-3xl border border-line bg-white p-5">
          <h2 className="font-display text-2xl font-extrabold">{preview.list.name}</h2>
          <p className="text-sm text-ink-soft">{preview.share_role === 'editor' ? 'You were invited to add and edit items.' : 'You were invited to view this list.'}</p>
          <ul className="mt-4 space-y-1">
            {preview.list.items.map((item) => <li key={item.id} className={item.checked ? 'text-ink-mute line-through' : 'text-ink'}>{item.name} · {item.qty} {item.unit}{item.note ? ` (${item.note})` : ''}</li>)}
          </ul>
          <button type="button" disabled={joining || status === 'loading'} onClick={() => void join()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-2xl bg-leaf px-5 font-bold text-white disabled:opacity-60">
            {joining && <Loader2 size={16} className="animate-spin" aria-hidden />}
            {status === 'signed_in' ? 'Add to My List' : 'Log in to add to My List'}
          </button>
        </section>
      )}
    </div>
  );
}
