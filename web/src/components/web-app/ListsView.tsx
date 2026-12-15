'use client';

import { labeledName } from '@/lib/product-variants';
import { AnimatePresence, Reorder, motion, useDragControls } from 'framer-motion';
import Link from 'next/link';
import { Copy, GripVertical, Heart, ListPlus, Loader2, MessageCircle, Pencil, Plus, Share2, ShoppingBasket, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Modal } from '@/components/ui/Modal';
import { accountRequest } from '@/lib/account-api';
import { useStorefrontCart } from '@/lib/cart';
import { cn } from '@/lib/format';
import { useCustomerSession } from '@/lib/customer-session';
import { useLists } from '@/lib/lists';
import { convertListToBasket, type BasketConversion, type ListItem, type ShoppingList } from '@/lib/lists-model';
import { useMarketPath } from '@/lib/market-base';
import { isStorefrontProduct, withoutProtectedPrices, type StorefrontProduct } from '@/lib/storefront';

const apiUrl = () => process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? '';

async function fetchProduct(id: string): Promise<StorefrontProduct | null> {
  try {
    const response = await fetch(`${apiUrl()}/products/${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (!response.ok) return null;
    const value: unknown = await response.json();
    return isStorefrontProduct(value) ? withoutProtectedPrices(value) : null;
  } catch {
    return null;
  }
}

function useProductSearch(query: string) {
  const [results, setResults] = useState<StorefrontProduct[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !apiUrl()) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`${apiUrl()}/products?page=0&size=6&q=${encodeURIComponent(q)}`, { signal: controller.signal, cache: 'no-store' })
        .then((response) => (response.ok ? response.json() : { items: [] }))
        .then((data: { items?: unknown[] }) => setResults((data.items ?? []).filter(isStorefrontProduct).map(withoutProtectedPrices)))
        .catch(() => {});
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  return results;
}

function ItemRow({ list, item, readOnly }: { list: ShoppingList; item: ListItem; readOnly: boolean }) {
  const { updateItem, removeItem } = useLists();
  const controls = useDragControls();
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note));
  return (
    <Reorder.Item value={item} dragListener={false} dragControls={controls} as="li" className="rounded-2xl border border-line bg-white p-3">
      <div className="flex items-start gap-2">
        {!readOnly && (
          <button type="button" aria-label={`Drag to reorder ${item.name}`} onPointerDown={(event) => controls.start(event)} className="-ml-1 grid h-11 w-7 shrink-0 cursor-grab touch-none place-items-center text-ink-mute active:cursor-grabbing">
            <GripVertical size={18} aria-hidden />
          </button>
        )}
        <input
          type="checkbox"
          checked={item.checked}
          disabled={readOnly}
          onChange={(event) => updateItem(list.id, item.id, { checked: event.target.checked })}
          aria-label={`Got ${item.name}`}
          className="mt-2.5 h-6 w-6 shrink-0 accent-leaf"
        />
        <div className="min-w-0 flex-1 pt-2">
          <p className={cn('break-words font-bold leading-snug text-ink', item.checked && 'text-ink-mute line-through')}>{item.name}</p>
          {!item.product_id && <p className="text-xs text-ink-mute">Not in the catalog</p>}
          <div className="mt-2 flex items-center gap-2">
        <label className="sr-only" htmlFor={`qty-${item.id}`}>Quantity of {item.name}</label>
        <input
          id={`qty-${item.id}`}
          type="number"
          min="0.01"
          step="any"
          disabled={readOnly}
          value={item.qty}
          onChange={(event) => { const qty = Number(event.target.value); if (qty > 0) updateItem(list.id, item.id, { qty }); }}
          className="h-10 w-20 rounded-xl border border-line px-2 text-right"
        />
        <span className="min-w-0 max-w-[6rem] truncate text-sm text-ink-soft">{item.unit}</span>
        {!readOnly && (
          <button type="button" aria-label={`${noteOpen ? 'Hide' : 'Add'} note for ${item.name}`} aria-expanded={noteOpen} onClick={() => setNoteOpen((value) => !value)} className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-xl text-ink-soft hover:bg-leaf-soft"><Pencil size={16} aria-hidden /></button>
        )}
          </div>
        </div>
        {!readOnly && (
          <button type="button" aria-label={`Remove ${item.name}`} onClick={() => removeItem(list.id, item.id)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-red-700 hover:bg-red-50"><Trash2 size={16} aria-hidden /></button>
        )}
      </div>
      {(noteOpen || (readOnly && item.note)) && (
        <label className="mt-2 block">
          <span className="sr-only">Note for {item.name}</span>
          <input disabled={readOnly} value={item.note} maxLength={300} onChange={(event) => updateItem(list.id, item.id, { note: event.target.value })} placeholder="Note, e.g. ripe ones, small size" className="h-11 w-full rounded-xl border border-line px-3 text-sm" />
        </label>
      )}
    </Reorder.Item>
  );
}

function AddItemForm({ list }: { list: ShoppingList }) {
  const { addProduct, addFreeText } = useLists();
  const [text, setText] = useState('');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState('');
  const results = useProductSearch(text);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    addFreeText(list.id, text, Number(qty) > 0 ? Number(qty) : 1, unit);
    setText('');
    setQty('1');
    setUnit('');
  };
  return (
    <form onSubmit={submit} className="relative rounded-2xl border border-dashed border-line bg-white p-3">
      <div className="flex flex-wrap gap-2">
        <label className="min-w-[12rem] flex-1">
          <span className="sr-only">Item or product</span>
          <input value={text} onChange={(event) => setText(event.target.value)} maxLength={120} placeholder="Add an item or search products" className="h-11 w-full rounded-xl border border-line px-3" autoComplete="off" />
        </label>
        <label><span className="sr-only">Quantity</span><input type="number" min="0.01" step="any" value={qty} onChange={(event) => setQty(event.target.value)} className="h-11 w-20 rounded-xl border border-line px-2 text-right" /></label>
        <label><span className="sr-only">Unit</span><input value={unit} onChange={(event) => setUnit(event.target.value)} maxLength={20} placeholder="unit" className="h-11 w-20 rounded-xl border border-line px-2" /></label>
        <button type="submit" className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-leaf px-4 font-bold text-white"><Plus size={17} aria-hidden /> Add</button>
      </div>
      {results.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-xl border border-line" aria-label="Matching products">
          {results.map((product) => (
            <li key={product.id}>
              <button type="button" onClick={() => { addProduct(list.id, product, Number(qty) > 0 ? Number(qty) : 1); setText(''); }} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-leaf-soft">
                <span className="font-bold text-ink">{labeledName(product)}</span><span className="text-ink-mute">{product.category} · per {product.unit}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

function ShareDialog({ list, open, onClose }: { list: ShoppingList; open: boolean; onClose: () => void }) {
  const { getIdToken } = useCustomerSession();
  const marketPath = useMarketPath();
  const [role, setRole] = useState<'viewer' | 'editor'>('editor');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const create = async () => {
    setBusy(true);
    setMessage('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Log in to share lists.');
      const result = await accountRequest<{ token: string }>(token, `/me/lists/${list.id}/share`, { body: { role } });
      setLink(`${window.location.origin}${marketPath(`/list/join/${result.token}`)}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not create a share link.');
    } finally {
      setBusy(false);
    }
  };
  const share = async () => {
    const text = `Help with my Saplaya list "${list.name}"`;
    if (navigator.share) {
      try { await navigator.share({ title: list.name, text, url: link }); return; } catch { /* cancelled */ }
    }
    await navigator.clipboard.writeText(link);
    setMessage('Link copied.');
  };
  return (
    <Modal open={open} onClose={onClose} title={`Share "${list.name}"`}>
      {!list.synced ? (
        <p className="text-ink-soft">Saving this list to your account… try again in a moment.</p>
      ) : !link ? (
        <div className="space-y-3">
          <fieldset className="space-y-2">
            <legend className="font-bold">People with the link can</legend>
            {(['editor', 'viewer'] as const).map((value) => (
              <label key={value} className="flex min-h-11 items-center gap-3 rounded-2xl border border-line px-3">
                <input type="radio" name="share-role" checked={role === value} onChange={() => setRole(value)} className="h-5 w-5 accent-leaf" />
                <span><b>{value === 'editor' ? 'Add and edit items' : 'View only'}</b><span className="block text-sm text-ink-soft">{value === 'editor' ? 'Family or shop staff can add what they need. They’ll need a Saplaya account.' : 'Anyone with the link can see the list.'}</span></span>
              </label>
            ))}
          </fieldset>
          <button type="button" disabled={busy} onClick={() => void create()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-leaf font-bold text-white disabled:opacity-60">{busy && <Loader2 size={16} className="animate-spin" aria-hidden />} Create link</button>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block"><span className="sr-only">Share link</span><input readOnly value={link} onFocus={(event) => event.target.select()} className="h-11 w-full rounded-xl border border-line px-3 text-sm" /></label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" onClick={() => void share()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-leaf font-bold text-white"><Share2 size={16} aria-hidden /> Share</button>
            <a href={`https://wa.me/?text=${encodeURIComponent(`Help with my Saplaya list "${list.name}": ${link}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-bold text-white"><MessageCircle size={16} aria-hidden /> WhatsApp</a>
            <button type="button" onClick={() => void navigator.clipboard.writeText(link).then(() => setMessage('Link copied.'))} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-line font-bold"><Copy size={16} aria-hidden /> Copy</button>
          </div>
        </div>
      )}
      {message && <p role="status" className="mt-3 text-sm font-semibold text-leaf-deep">{message}</p>}
    </Modal>
  );
}

const PROBLEM_TEXT: Record<BasketConversion<StorefrontProduct>['problems'][number]['reason'], string> = {
  unavailable: 'out of stock',
  free_text: 'not in the catalog; buy separately',
  below_minimum: 'below the wholesale minimum',
  stock_limited: 'limited stock',
};

export function ListsView({ initialListId }: { initialListId?: string | null }) {
  const { lists, createList, renameList, deleteList, reorderItems, syncing, syncError, ready } = useLists();
  const { status, openAuth } = useCustomerSession();
  const { addLines, preferredMode } = useStorefrontCart();
  const [selectedId, setSelectedId] = useState<string | null>(initialListId ?? null);
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [sharing, setSharing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [conversion, setConversion] = useState<BasketConversion<StorefrontProduct> | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const signedIn = status === 'signed_in' || status === 'needs_registration';

  const selected = useMemo(() => lists.find((list) => list.id === selectedId) ?? lists.find((list) => list.kind === 'list') ?? lists[0], [lists, selectedId]);
  const readOnly = selected?.role === 'viewer';

  const toBasket = async () => {
    if (!selected) return;
    setConverting(true);
    try {
      const ids = [...new Set(selected.items.filter((item) => item.product_id && !item.checked).map((item) => item.product_id!))];
      const products = await Promise.all(ids.map(fetchProduct));
      const catalog = new Map(products.filter((product): product is StorefrontProduct => product !== null).map((product) => [product.id, product]));
      const result = convertListToBasket(selected.items, catalog, preferredMode);
      addLines(result.add);
      setConversion(result);
    } finally {
      setConverting(false);
    }
  };

  if (!ready || !selected) return <div className="mx-auto max-w-5xl px-4 py-10"><div className="h-40 animate-pulse rounded-3xl bg-line" /></div>;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">My List</h1>
      {!signedIn && status !== 'loading' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sun-soft px-4 py-3">
          <p className="text-sm text-ink">Your lists are saved on this device. Log in to keep them on all your devices and share them.</p>
          <button type="button" onClick={() => openAuth('Log in to sync and share your lists. You can also keep them on this device as a guest.')} className="min-h-11 rounded-xl bg-leaf px-4 text-sm font-bold text-white">Log in or register</button>
        </div>
      )}
      {syncError && <p role="status" className="mt-3 text-sm font-semibold text-amber-800">{syncError}</p>}

      <div className="mt-5 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Your lists">
        {lists.map((list) => (
          <button key={list.id} type="button" role="tab" aria-selected={list.id === selected.id} onClick={() => { setSelectedId(list.id); setConversion(null); }} className={cn('inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-bold', list.id === selected.id ? 'border-leaf bg-leaf-soft text-leaf-deep' : 'border-line bg-white text-ink-soft')}>
            {list.kind === 'wishlist' && <Heart size={15} aria-hidden />}{list.name}
            <span className="rounded-full bg-white px-1.5 text-xs">{list.items.length}</span>
            {list.role !== 'owner' && <span className="text-xs font-semibold text-ink-mute">· shared</span>}
          </button>
        ))}
        {naming ? (
          <form className="flex shrink-0 gap-1" onSubmit={(event) => { event.preventDefault(); const list = createList(newName); setSelectedId(list.id); setNaming(false); setNewName(''); }}>
            <label className="sr-only" htmlFor="new-list-name">New list name</label>
            <input id="new-list-name" ref={nameRef} autoFocus value={newName} maxLength={60} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. This week" className="h-11 w-40 rounded-full border border-line px-3 text-sm" />
            <button type="submit" className="min-h-11 rounded-full bg-leaf px-3 text-sm font-bold text-white">Create</button>
            <button type="button" aria-label="Cancel" onClick={() => setNaming(false)} className="grid h-11 w-11 place-items-center rounded-full"><X size={16} aria-hidden /></button>
          </form>
        ) : (
          <button type="button" onClick={() => setNaming(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-dashed border-leaf px-4 text-sm font-bold text-leaf-deep"><ListPlus size={16} aria-hidden /> New list</button>
        )}
      </div>

      <section className="mt-4 rounded-3xl border border-line bg-milk p-4 sm:p-5" role="tabpanel" aria-label={selected.name}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {selected.role === 'owner' && selected.kind === 'list' ? (
            <label className="min-w-0 flex-1">
              <span className="sr-only">List name</span>
              <input value={selected.name} maxLength={60} onChange={(event) => renameList(selected.id, event.target.value)} className="h-11 w-full max-w-sm rounded-xl border border-transparent bg-transparent px-2 font-display text-2xl font-extrabold hover:border-line focus:border-line focus:bg-white" />
            </label>
          ) : <h2 className="font-display text-2xl font-extrabold">{selected.name}{readOnly && <span className="ml-2 text-sm font-bold text-ink-mute">View only</span>}</h2>}
          <div className="flex flex-wrap gap-2">
            {selected.kind === 'list' && selected.role === 'owner' && (
              <button type="button" onClick={() => (signedIn ? setSharing(true) : openAuth('Log in to share this list with family or staff.'))} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm font-bold"><Share2 size={16} aria-hidden /> Share</button>
            )}
            {selected.kind === 'list' && (
              <button type="button" onClick={() => { if (window.confirm(selected.role === 'owner' ? `Delete "${selected.name}"?` : `Leave "${selected.name}"?`)) deleteList(selected.id); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm font-bold text-red-700"><Trash2 size={16} aria-hidden /> {selected.role === 'owner' ? 'Delete' : 'Leave'}</button>
            )}
          </div>
        </div>

        {!readOnly && <div className="mt-4"><AddItemForm list={selected} /></div>}

        {selected.items.length === 0 ? (
          <p className="mt-6 text-center text-ink-soft">{selected.kind === 'wishlist' ? 'Tap + on any product to save it here.' : 'Nothing on this list yet.'}</p>
        ) : (
          <Reorder.Group axis="y" values={selected.items} onReorder={(items) => !readOnly && reorderItems(selected.id, items)} className="mt-4 space-y-2">
            {selected.items.map((item) => <ItemRow key={item.id} list={selected} item={item} readOnly={readOnly} />)}
          </Reorder.Group>
        )}

        {selected.items.some((item) => item.product_id && !item.checked) && (
          <button type="button" disabled={converting} onClick={() => void toBasket()} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-leaf px-5 font-extrabold text-white shadow-soft disabled:opacity-60 sm:w-auto">
            {converting ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <ShoppingBasket size={18} aria-hidden />} Add all to basket
          </button>
        )}
        <AnimatePresence>
          {conversion && (
            <motion.div role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 rounded-2xl border border-line bg-white p-4">
              <p className="font-bold text-ink">{conversion.add.length ? `${conversion.add.length} item${conversion.add.length === 1 ? '' : 's'} added to your basket.` : 'Nothing could be added right now.'}</p>
              {conversion.problems.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm text-amber-800">
                  {conversion.problems.map((problem, index) => <li key={`${problem.name}-${index}`}>{problem.name}: {problem.detail ?? PROBLEM_TEXT[problem.reason]}</li>)}
                </ul>
              )}
              {conversion.add.length > 0 && <Link href="/checkout" className="mt-3 inline-flex min-h-11 items-center gap-1 font-bold text-leaf-deep underline">Go to checkout</Link>}
            </motion.div>
          )}
        </AnimatePresence>
        {syncing && <p className="mt-3 text-xs text-ink-mute">Syncing…</p>}
      </section>
      <ShareDialog list={selected} open={sharing} onClose={() => setSharing(false)} />
    </div>
  );
}
