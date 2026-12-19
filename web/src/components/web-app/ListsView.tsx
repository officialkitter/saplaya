'use client';

import { labeledName } from '@/lib/product-variants';
import { AnimatePresence, Reorder, motion, useDragControls } from 'framer-motion';
import Link from 'next/link';
import { Copy, GripVertical, Heart, ListPlus, Loader2, MessageCircle, Pencil, Share2, ShoppingBasket, X } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Modal } from '@/components/ui/Modal';
import { accountRequest } from '@/lib/account-api';
import { useStorefrontCart } from '@/lib/cart';
import { cn } from '@/lib/format';
import { useCustomerSession } from '@/lib/customer-session';
import { useLists } from '@/lib/lists';
import { convertListToBasket, type BasketConversion, type ListItem, type ShoppingList } from '@/lib/lists-model';
import { useMarketPath } from '@/lib/market-base';
import styles from './lists.module.css';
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
  const [qty, setQty] = useState(String(item.qty));
  useEffect(() => setQty(String(item.qty)), [item.qty]);
  const saveQty = () => {
    const value = Number(qty.replace(',', '.'));
    if (qty.trim() && Number.isFinite(value) && value > 0) updateItem(list.id, item.id, { qty: Math.round(value * 100) / 100 });
    else setQty(String(item.qty));
  };
  return (
    <Reorder.Item value={item} dragListener={false} dragControls={controls} as="li" className={cn(styles.enter, item.checked && styles.done)}>
      <div className={styles.row}>
        {!readOnly && (
          <button type="button" aria-label={`Drag to move ${item.name}`} onPointerDown={(event) => controls.start(event)} className={cn(styles.grip, 'grid h-11 w-6 shrink-0 cursor-grab touch-none place-items-center text-ink-mute active:cursor-grabbing')}>
            <GripVertical size={16} aria-hidden />
          </button>
        )}
        <label className={styles.tick}>
          <input type="checkbox" checked={item.checked} disabled={readOnly} onChange={(event) => updateItem(list.id, item.id, { checked: event.target.checked })} aria-label={`Got ${item.name}`} />
          <span aria-hidden>
            <svg width="14" height="14" viewBox="0 0 14 14"><path d="M2.5 7.5 5.6 10.4 11.5 3.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </label>
        <div className="min-w-0 flex-1 py-1">
          <span className={cn(styles.hand, styles.name)}>{item.name}</span>
          {!item.product_id && <span className="block text-[11px] font-semibold leading-tight text-ink-mute">not linked to a market item</span>}
        </div>
        <label className="flex shrink-0 items-baseline gap-1">
          <span className="sr-only">How much {item.name}</span>
          <input
            inputMode="decimal"
            disabled={readOnly}
            value={qty}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setQty(event.target.value.replace(/[^\d.,]/g, ''))}
            onBlur={saveQty}
            onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }}
            className={cn(styles.hand, styles.qty)}
          />
          <span className={cn(styles.hand, styles.unit, 'max-w-[4.5rem] overflow-hidden text-ellipsis whitespace-nowrap py-1 leading-normal')}>{item.unit}</span>
        </label>
        {!readOnly && (
          <>
            <button type="button" aria-label={`${noteOpen ? 'Hide' : 'Write a'} note for ${item.name}`} aria-expanded={noteOpen} onClick={() => setNoteOpen((value) => !value)} className={cn('grid h-11 w-9 shrink-0 place-items-center rounded-lg hover:bg-leaf-soft', item.note ? 'text-[#8D6E00]' : 'text-ink-mute')}><Pencil size={15} aria-hidden /></button>
            <button type="button" aria-label={`Cross ${item.name} off the list`} onClick={() => removeItem(list.id, item.id)} className="grid h-11 w-9 shrink-0 place-items-center rounded-lg text-ink-mute hover:bg-red-50 hover:text-red-700"><X size={17} aria-hidden /></button>
          </>
        )}
      </div>
      {(noteOpen || (readOnly && item.note)) && (
        <label className="block pb-1 pl-[3.4rem] pr-2">
          <span className="sr-only">Note for {item.name}</span>
          <input disabled={readOnly} value={item.note} maxLength={300} onChange={(event) => updateItem(list.id, item.id, { note: event.target.value })} placeholder="e.g. ripe ones, the small size" className={cn(styles.hand, styles.note)} />
        </label>
      )}
    </Reorder.Item>
  );
}

/** The last ruled line of the page: write an item, or pick a match from the market. */
function AddItemForm({ list }: { list: ShoppingList }) {
  const { addProduct, addFreeText } = useLists();
  const [text, setText] = useState('');
  const results = useProductSearch(text);
  // "2 kg onions", "onions 2kg" or just "onions" all work.
  const parse = (raw: string) => {
    const lead = raw.match(/^\s*(\d+(?:[.,]\d+)?)\s*([a-zA-Z]{1,8})?\s+(.+)$/);
    if (lead) return { name: lead[3].trim(), qty: Number(lead[1].replace(',', '.')), unit: lead[2] ?? '' };
    const tail = raw.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*([a-zA-Z]{1,8})?\s*$/);
    if (tail) return { name: tail[1].trim(), qty: Number(tail[2].replace(',', '.')), unit: tail[3] ?? '' };
    return { name: raw.trim(), qty: 1, unit: '' };
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const entry = parse(text);
    if (!entry.name) return;
    setText('');
    // "onions" written by hand becomes the market's Onion when the match is clear.
    const stem = (value: string) => value.toLowerCase().trim().replace(/oes$/, 'o').replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
    // Same product, and the unit they wrote (if any), so "5 kg" never becomes 5 buckets.
    const unitOf = (value: string) => {
      const unit = value.toLowerCase().trim();
      if (/^(kg|kgs|kilo|kilos)$/.test(unit)) return 'kg';
      if (/^(l|lt|ltr|litre|liter|litres|liters)$/.test(unit)) return 'litre';
      if (/^(g|gm|gram|grams)$/.test(unit)) return 'g';
      if (/^(pc|pcs|piece|pieces)$/.test(unit)) return 'piece';
      return unit;
    };
    const same = (product: StorefrontProduct) => stem(product.name) === stem(entry.name) && (!entry.unit || unitOf(product.unit) === unitOf(entry.unit));
    let match = results.find(same);
    if (!match && apiUrl()) {
      // Enter pressed before the suggestions arrived: look it up once.
      const found = await fetch(`${apiUrl()}/products?page=0&size=6&q=${encodeURIComponent(entry.name)}`, { cache: 'no-store' })
        .then((response) => (response.ok ? response.json() : { items: [] }))
        .then((data: { items?: unknown[] }) => (data.items ?? []).filter(isStorefrontProduct).map(withoutProtectedPrices))
        .catch(() => [] as StorefrontProduct[]);
      match = found.find(same);
    }
    if (match) addProduct(list.id, match, entry.qty > 0 ? entry.qty : 1);
    else addFreeText(list.id, entry.name, entry.qty > 0 ? entry.qty : 1, entry.unit);
  };
  const qty = parse(text).qty;
  return (
    <form onSubmit={(event) => void submit(event)} className="relative">
      <div className={styles.row}>
        <span aria-hidden className="grid h-11 w-[3.4rem] shrink-0 place-items-center text-leaf"><ListPlus size={20} /></span>
        <label className="min-w-0 flex-1">
          <span className="sr-only">Write an item, for example 2 kg onions</span>
          <input value={text} onChange={(event) => setText(event.target.value)} maxLength={120} placeholder="write the next one… e.g. 2 kg onions" className={cn(styles.hand, styles.write)} autoComplete="off" enterKeyHint="done" />
        </label>
        {text.trim() && <button type="submit" className="mr-1 min-h-10 shrink-0 rounded-full bg-leaf px-4 text-sm font-bold text-white">Add</button>}
      </div>
      {results.length > 0 && (
        <div className="mx-2 mb-2 rounded-xl border border-[#E6E1CF] bg-white shadow-soft">
          <p className="px-3 pt-2 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-mute">At the market today</p>
          <ul aria-label="Matching products">
            {results.map((product) => (
              <li key={product.id}>
                <button type="button" onClick={() => { addProduct(list.id, product, qty > 0 ? qty : 1); setText(''); }} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-leaf-soft">
                  <span className="font-bold text-ink">{labeledName(product)}</span><span className="text-ink-mute">sold per {product.unit}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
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
  unavailable: 'none at the market today',
  free_text: 'written by hand, so choose it in the market yourself',
  below_minimum: 'less than the wholesale minimum',
  stock_limited: 'only a little left, so we added what there is',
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

  if (!ready || !selected) return <div className="mx-auto max-w-3xl px-4 py-10"><div className="h-40 animate-pulse rounded-3xl bg-line" /></div>;

  const toGet = selected.items.filter((item) => !item.checked).length;
  const got = selected.items.length - toGet;

  return (
    <div className="mx-auto max-w-3xl px-3 pb-16 pt-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">My List</h1>
          <p className="mt-1 text-sm text-ink-soft">Write it the way you would on paper. Tick things off as you go.</p>
        </div>
        {syncing && <p className="text-xs text-ink-mute">Saving…</p>}
      </div>
      {!signedIn && status !== 'loading' && (
        <p className="mt-3 px-1 text-sm text-ink-soft">
          This list lives on this phone for now.{' '}
          <button type="button" onClick={() => openAuth('Log in to keep your lists on every device and share them with family.')} className="font-bold text-leaf-deep underline underline-offset-2">Log in</button>{' '}
          to keep it everywhere and share it.
        </p>
      )}
      {syncError && <p role="status" className="mt-3 px-1 text-sm font-semibold text-amber-800">{syncError}</p>}

      <div className={cn(styles.tabs, 'mt-5')} role="tablist" aria-label="Your lists">
        {lists.map((list) => (
          <button key={list.id} type="button" role="tab" aria-selected={list.id === selected.id} onClick={() => { setSelectedId(list.id); setConversion(null); }} className={styles.tab}>
            {list.kind === 'wishlist' && <Heart size={14} aria-hidden className="text-red-500" />}{list.name}
            <span className="text-xs font-semibold text-ink-mute">{list.items.length}</span>
            {list.role !== 'owner' && <span className="text-xs font-semibold text-ink-mute">· shared</span>}
          </button>
        ))}
        {naming ? (
          <form className="flex shrink-0 items-center gap-1 pb-1" onSubmit={(event) => { event.preventDefault(); const list = createList(newName); setSelectedId(list.id); setNaming(false); setNewName(''); }}>
            <label className="sr-only" htmlFor="new-list-name">Name the new list</label>
            <input id="new-list-name" ref={nameRef} autoFocus value={newName} maxLength={60} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. Saturday market" className="h-10 w-40 rounded-full border border-line bg-white px-3 text-sm" />
            <button type="submit" className="min-h-10 rounded-full bg-leaf px-3 text-sm font-bold text-white">Start</button>
            <button type="button" aria-label="Cancel" onClick={() => setNaming(false)} className="grid h-10 w-10 place-items-center rounded-full"><X size={16} aria-hidden /></button>
          </form>
        ) : (
          <button type="button" onClick={() => setNaming(true)} className={cn(styles.tab, '!bg-transparent !text-leaf-deep border-dashed')}><ListPlus size={15} aria-hidden /> New list</button>
        )}
      </div>

      <section className={cn(styles.paper, 'pb-3 pt-3')} role="tabpanel" aria-label={selected.name}>
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 pl-[3.4rem] pr-3">
          {selected.role === 'owner' && selected.kind === 'list' ? (
            <label className="min-w-0 flex-1">
              <span className="sr-only">List name</span>
              <input value={selected.name} maxLength={60} onChange={(event) => renameList(selected.id, event.target.value)} className={cn(styles.hand, 'h-11 w-full max-w-sm border-0 bg-transparent text-[1.9rem] font-bold text-leaf-deep outline-none')} />
            </label>
          ) : <h2 className={cn(styles.hand, 'text-[1.9rem] font-bold text-leaf-deep')}>{selected.name}{readOnly && <span className="ml-2 font-body text-sm font-bold text-ink-mute">you can look, not edit</span>}</h2>}
          <div className="flex gap-1">
            {selected.kind === 'list' && selected.role === 'owner' && (
              <button type="button" onClick={() => (signedIn ? setSharing(true) : openAuth('Log in to share this list with family or your shop staff.'))} className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-leaf-deep hover:bg-leaf-soft"><Share2 size={15} aria-hidden /> Share</button>
            )}
            {selected.kind === 'list' && (
              <button type="button" aria-label={selected.role === 'owner' ? `Throw away ${selected.name}` : `Leave ${selected.name}`} onClick={() => { if (window.confirm(selected.role === 'owner' ? `Throw away "${selected.name}"? This can't be undone.` : `Leave "${selected.name}"?`)) deleteList(selected.id); }} className="grid h-10 w-10 place-items-center rounded-full text-ink-mute hover:bg-red-50 hover:text-red-700"><RemoveIcon size={16} aria-hidden /></button>
            )}
          </div>
        </div>
        {selected.items.length > 0 && (
          <p className="pl-[3.4rem] text-xs font-semibold text-ink-mute">{toGet === 0 ? 'All done. Nice.' : got === 0 ? `${toGet} thing${toGet === 1 ? '' : 's'} to get` : `${got} of ${selected.items.length} ticked off`}</p>
        )}

        {selected.items.length === 0 && (
          <p className={cn(styles.hand, 'pl-[3.4rem] pr-4 pt-2 text-[1.35rem] leading-[3rem] text-ink-mute')}>
            {selected.kind === 'wishlist' ? 'Tap the heart on any product and it lands here.' : 'Nothing written yet. Start with what runs out first: sugar, onions, cooking oil…'}
          </p>
        )}
        {selected.items.length > 0 && (
          <Reorder.Group axis="y" values={selected.items} onReorder={(items) => !readOnly && reorderItems(selected.id, items)} className="mt-1">
            {selected.items.map((item) => <ItemRow key={item.id} list={selected} item={item} readOnly={readOnly} />)}
          </Reorder.Group>
        )}
        {!readOnly && <AddItemForm list={selected} />}
      </section>

      {selected.items.some((item) => item.product_id && !item.checked) && (
        <button type="button" disabled={converting} onClick={() => void toBasket()} className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-leaf px-6 font-extrabold text-white shadow-soft transition active:scale-[0.98] disabled:opacity-60 sm:w-auto">
          {converting ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <ShoppingBasket size={18} aria-hidden />} Put what’s left in my basket
        </button>
      )}
      <AnimatePresence>
        {conversion && (
          <motion.div role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 rounded-2xl border border-line bg-white p-4">
            <p className="font-bold text-ink">{conversion.add.length ? `Done. ${conversion.add.length} item${conversion.add.length === 1 ? ' is' : 's are'} in your basket.` : 'We couldn’t add anything just now.'}</p>
            {conversion.problems.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm text-amber-800">
                {conversion.problems.map((problem, index) => <li key={`${problem.name}-${index}`}><b>{problem.name}</b>: {problem.detail ?? PROBLEM_TEXT[problem.reason]}</li>)}
              </ul>
            )}
            {conversion.add.length > 0 && <Link href="/checkout" className="mt-3 inline-flex min-h-11 items-center gap-1 font-bold text-leaf-deep underline">Go to checkout</Link>}
          </motion.div>
        )}
      </AnimatePresence>
      <ShareDialog list={selected} open={sharing} onClose={() => setSharing(false)} />
    </div>
  );
}
