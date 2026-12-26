'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, ImageOff, RefreshCw, Search, Undo2, Wand2, X } from 'lucide-react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { PhotoFinder } from '@/components/admin/PhotoFinder';
import { PhotoPicker } from '@/components/admin/PhotoPicker';
import { uploadProductPhoto } from '@/lib/photo-upload';
import { Button } from '@/components/ui/Button';
import { SmartImage } from '@/components/ui/SmartImage';
import { fetchAdmin } from '@/lib/supabase';
import type { PhotoFrame } from '@/lib/storefront-contract';
import { useToast } from '@/lib/store';
import { userFacingMessage } from '@/lib/user-facing-error';

type Status = 'hidden' | 'missing' | 'small' | 'background' | 'good';
type Proposal = { id: string; image_url: string; note: string | null; created_at: string };
type AuditItem = {
  id: string;
  name: string;
  family: string | null;
  color: string | null;
  variety: string | null;
  image_url: string | null;
  can_revert: boolean;
  cleaned: boolean;
  check: { width: number; height: number; white_border: number } | null;
  credit: { source: string; author: string | null; license: string; page_url: string } | null;
  /** How the photo sits on the shop card: the staff choice, and what shoppers see. */
  fit_choice: FitChoice;
  fit: 'fill' | 'white';
  frame: PhotoFrame | null;
  /** Hidden from the shop because it shows the wrong product. */
  hidden: boolean;
  hidden_reason: string | null;
  /** A replacement photo waiting for approval. */
  proposal: Proposal | null;
  status: Status;
};
type FitChoice = 'auto' | 'fill' | 'white';
const FIT_CHOICES: { id: FitChoice; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Fills the card when the photo has its own background; whole on white otherwise' },
  { id: 'fill', label: 'Fill card', hint: 'Covers the whole card, edge to edge' },
  { id: 'white', label: 'On white', hint: 'The whole product on white, never cropped' },
];

const STATUS: Record<Status, { label: string; hint: string; tone: string }> = {
  hidden: { label: 'Hidden', hint: 'Shows a different product, so shoppers do not see it', tone: 'bg-[#FFEBEE] text-[#B71C1C]' },
  missing: { label: 'No photo', hint: 'Shoppers see a sibling photo or a plain tile', tone: 'bg-[#FFEBEE] text-[#B71C1C]' },
  background: { label: 'Background not white', hint: 'A busy or tinted background', tone: 'bg-sun-soft text-ink' },
  small: { label: 'Small photo', hint: 'Under 600 pixels: looks soft on large screens', tone: 'bg-sun-soft text-ink' },
  good: { label: 'Good', hint: 'Sharp, on white', tone: 'bg-leaf-soft text-leaf-deep' },
};
const ORDER: Status[] = ['hidden', 'missing', 'background', 'small', 'good'];

/** "Apple, red" from the option: what to search for in photo libraries. */
function searchTerms(item: AuditItem) {
  const base = (item.family ?? item.name.split(/[/,(-]/)[0]).trim();
  return [item.color && item.color !== 'mixed' ? item.color : null, item.variety, base].filter(Boolean).join(' ');
}

export default function PhotosPage() {
  return (
    <Guarded perm="catalog.manage">
      <ProductPhotos />
    </Guarded>
  );
}

function ProductPhotos() {
  const push = useToast((state) => state.push);
  const [items, setItems] = useState<AuditItem[]>([]);
  const [ai, setAi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Status | 'all' | 'review'>('all');
  const [query, setQuery] = useState('');
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [finding, setFinding] = useState<AuditItem | null>(null);
  const [cleaning, setCleaning] = useState<{ done: number; failed: number; remaining: number } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchAdmin<{ items: AuditItem[]; ai: boolean }>('/admin/photos/audit');
      setItems(result.items);
      setAi(result.ai);
    } catch (error) {
      push(userFacingMessage(error, 'Could not load product photos.'), 'bad');
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => { void load(); }, [load]);

  // Every word must appear in the name, family, colour or variety: "red apple", "bean", "spinach baby".
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchesQuery = (item: AuditItem) => !words.length
    || words.every((word) => [item.name, item.family, item.color, item.variety].filter(Boolean).join(' ').toLowerCase().includes(word));
  const matched = useMemo(() => items.filter(matchesQuery), [items, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.fromEntries(ORDER.map((status) => [status, matched.filter((item) => item.status === status).length])) as Record<Status, number>, [matched]);
  const shown = matched
    .filter((item) => filter === 'all' || (filter === 'review' ? Boolean(item.proposal) : item.status === filter))
    .sort((a, b) => Number(Boolean(b.proposal)) - Number(Boolean(a.proposal)) || ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
  const awaiting = items.filter((item) => item.proposal).length;
  const uncleaned = items.filter((item) => item.image_url && !item.cleaned).length;

  /** Cleans every photo a few at a time: white background where plain, trimmed, centred, sized. */
  const cleanAll = async () => {
    const skip: string[] = [];
    let done = 0;
    setCleaning({ done: 0, failed: 0, remaining: uncleaned });
    try {
      for (;;) {
        const result = await fetchAdmin<{ results: { id: string; ok: boolean }[]; remaining: number }>('/admin/photos/clean-batch', {
          method: 'POST',
          body: JSON.stringify({ limit: 6, skip }),
        });
        for (const item of result.results) {
          if (item.ok) done += 1;
          else skip.push(item.id);
        }
        setCleaning({ done, failed: skip.length, remaining: result.remaining });
        if (!result.results.length || result.remaining === 0) break;
      }
      push(skip.length ? `${done} photos cleaned; ${skip.length} could not be read.` : `${done} photos cleaned.`, skip.length ? 'bad' : undefined);
    } catch (error) {
      push(userFacingMessage(error, 'Cleaning stopped. Run it again to continue.'), 'bad');
    } finally {
      setCleaning(null);
      void load();
    }
  };

  /** The admin's own photo from the gallery or camera: cleaned on the server, then saved on the option. */
  const upload = async (item: AuditItem, file: File) => {
    setUploading(item.id);
    try {
      const photo = await uploadProductPhoto(file);
      await fetchAdmin(`/admin/photos/catalog/${item.id}`, { method: 'PUT', body: JSON.stringify({ image_url: photo.url }) });
      push(photo.cleaned ? `New photo saved for ${item.name}.` : `New photo saved for ${item.name}. It could not be cleaned automatically.`);
      void load();
    } catch (error) {
      push(userFacingMessage(error, 'Could not upload this photo. Check the connection and try again.'), 'bad');
    } finally {
      setUploading(null);
    }
  };

  const setFit = async (item: AuditItem, fit: FitChoice) => {
    if (!item.image_url || item.fit_choice === fit) return;
    const previous = items;
    const shown = fit === 'auto' ? (item.check && item.check.white_border < 85 ? 'fill' : 'white') : fit;
    setItems((list) => list.map((entry) => (entry.image_url === item.image_url ? { ...entry, fit_choice: fit, fit: shown } : entry)));
    try {
      await fetchAdmin('/admin/photos/display', { method: 'PUT', body: JSON.stringify({ image_url: item.image_url, fit }) });
      void load();
    } catch (error) {
      setItems(previous);
      push(userFacingMessage(error, 'Could not save this choice.'), 'bad');
    }
  };

  /** Hides a wrong photo from the shop, or shows it again. */
  const setHidden = async (item: AuditItem, hidden: boolean) => {
    if (!item.image_url) return;
    try {
      await fetchAdmin('/admin/photos/visibility', { method: 'PUT', body: JSON.stringify({ image_url: item.image_url, hidden }) });
      push(hidden ? `${item.name}: photo hidden from the shop.` : `${item.name}: photo shown again.`);
      void load();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save this change.'), 'bad');
    }
  };

  /** Approves (puts on the product) or rejects a suggested photo. */
  const review = async (item: AuditItem, approve: boolean) => {
    if (!item.proposal) return;
    setReviewing(item.proposal.id);
    try {
      await fetchAdmin(`/admin/photos/proposals/${item.proposal.id}/review`, { method: 'POST', body: JSON.stringify({ approve }) });
      push(approve ? `New photo approved for ${item.name}.` : `Suggested photo for ${item.name} rejected.`);
      void load();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the review.'), 'bad');
    } finally {
      setReviewing(null);
    }
  };

  const revert = async (item: AuditItem) => {
    try {
      await fetchAdmin(`/admin/photos/catalog/${item.id}/revert`, { method: 'POST' });
      push(`Earlier photo of ${item.name} is back.`);
      void load();
    } catch (error) {
      push(userFacingMessage(error, 'Could not bring back the earlier photo.'), 'bad');
    }
  };

  const filterClass = (active: boolean) => `rounded-full px-3.5 py-2 text-sm font-extrabold transition ${active ? 'bg-leaf text-white' : 'bg-white text-ink-soft ring-1 ring-line hover:text-ink'}`;

  return (
    <>
      <PageHeader
        title="Product photos"
        subtitle="Every product on a clean white background, sharp and light enough for slow connections."
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={<RefreshCw size={16} />} onClick={() => void load()} disabled={loading || Boolean(cleaning)}>Refresh</Button>
            <Button icon={<Wand2 size={16} />} onClick={() => void cleanAll()} disabled={loading || Boolean(cleaning) || uncleaned === 0}>
              {cleaning ? `Cleaning… ${cleaning.done} done, ${cleaning.remaining} left` : `Clean ${uncleaned} photos`}
            </Button>
          </div>
        )}
      />

      <Panel className="mb-5">
        <p className="text-sm text-ink-soft">
          <strong className="text-ink">Add your own photo</strong> from the phone gallery or camera: it is made smaller, the background is turned white when it is plain,
          and small, medium and large copies are saved for fast loading. <strong className="text-ink">Search online</strong> is there when you want help finding a free-to-use photo
          {ai ? ' (suggestions are checked by AI for the right product)' : ''}. <strong className="text-ink">Clean</strong> tidies photos added earlier. Every change can be undone. <strong className="text-ink">Wrong product</strong> hides a photo from the shop at once; suggested replacements wait here for your approval. <strong className="text-ink">Auto / Fill card / On white</strong> sets how each photo sits on the shop card: photos with their own background fill the card by themselves.
        </p>
      </Panel>

      <div className="relative mb-3 max-w-xl">
        <Search size={18} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-mute" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search product photos, e.g. tomato, red apple, beans"
          aria-label="Search product photos"
          className="min-h-12 w-full rounded-2xl border border-line bg-white pl-11 pr-11 text-[15px] text-ink outline-none focus:border-leaf focus:ring-2 focus:ring-leaf/20"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-xl text-ink-mute hover:bg-milk hover:text-ink">
            <X size={16} aria-hidden />
          </button>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter photos">
        <button type="button" className={filterClass(filter === 'all')} onClick={() => setFilter('all')}>All {matched.length}</button>
        {awaiting > 0 && <button type="button" className={filterClass(filter === 'review')} onClick={() => setFilter('review')}>Awaiting approval {awaiting}</button>}
        {ORDER.map((status) => (
          <button key={status} type="button" className={filterClass(filter === status)} onClick={() => setFilter(status)} title={STATUS[status].hint}>
            {STATUS[status].label} {counts[status] ?? 0}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="py-10 text-center text-ink-soft">Checking photos…</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {!shown.length && (
            <p className="col-span-full rounded-2xl border border-line bg-white px-4 py-8 text-center text-ink-soft">
              {words.length ? <>No product photo matches “{query.trim()}”. <button type="button" onClick={() => setQuery('')} className="font-bold text-leaf-deep underline">Clear the search</button></> : 'Nothing in this group.'}
            </p>
          )}
          {shown.map((item) => (
            <div key={item.id} className="glass-surface flex flex-col overflow-hidden rounded-2xl">
              <div className="relative aspect-square bg-white">
                {item.image_url
                  ? <SmartImage src={item.image_url} alt={item.name} sizes="240px" className="absolute inset-0 h-full w-full" frame={item.frame} frameMode={item.fit === 'fill' ? 'cover' : 'contain'} imgClassName={item.fit === 'fill' ? '!object-cover' : 'p-3'} />
                  : <div className="grid h-full place-items-center text-ink-mute"><ImageOff size={36} aria-hidden /></div>}
                <span className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-extrabold ${STATUS[item.status].tone}`}>{STATUS[item.status].label}</span>
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <p className="line-clamp-2 text-sm font-extrabold">{item.name}</p>
                <p className="text-xs text-ink-soft">
                  {item.check ? `${item.check.width}×${item.check.height} · ${item.check.white_border}% white edge` : 'No photo yet'}
                  {item.cleaned ? ' · cleaned' : ''}
                </p>
                {item.image_url && (
                  <div role="radiogroup" aria-label={`How the ${item.name} photo sits on the card`} className="mt-1 grid grid-cols-3 gap-1 rounded-full bg-white p-1 ring-1 ring-line">
                    {FIT_CHOICES.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        role="radio"
                        aria-checked={item.fit_choice === choice.id}
                        title={choice.hint}
                        onClick={() => void setFit(item, choice.id)}
                        className={`rounded-full px-1.5 py-1 text-[11px] font-extrabold transition ${item.fit_choice === choice.id ? 'bg-leaf text-white' : 'text-ink-soft hover:text-ink'}`}
                      >
                        {choice.label}
                      </button>
                    ))}
                  </div>
                )}
                {item.hidden && <p className="rounded-lg bg-[#FFEBEE] px-2 py-1 text-xs font-bold text-[#B71C1C]">Hidden from the shop{item.hidden_reason ? `: ${item.hidden_reason}` : ''}</p>}
                {item.proposal && (
                  <div className="rounded-xl border-2 border-sun bg-sun-soft p-2">
                    <p className="text-xs font-extrabold text-ink">Suggested photo, awaiting your approval</p>
                    <div className="relative mt-1.5 aspect-square overflow-hidden rounded-lg bg-white">
                      <SmartImage src={item.proposal.image_url} alt={`Suggested photo for ${item.name}`} sizes="200px" className="absolute inset-0 h-full w-full" imgClassName="p-2" />
                    </div>
                    {item.proposal.note && <p className="mt-1 text-[11px] text-ink-soft">{item.proposal.note}</p>}
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      <Button size="sm" icon={<Check size={14} />} disabled={reviewing === item.proposal.id} onClick={() => void review(item, true)}>Approve</Button>
                      <Button size="sm" variant="ghost" icon={<X size={14} />} disabled={reviewing === item.proposal.id} onClick={() => void review(item, false)}>Reject</Button>
                    </div>
                  </div>
                )}
                {item.credit && <a href={item.credit.page_url} target="_blank" rel="noopener noreferrer nofollow" className="truncate text-xs text-ink-soft underline">{item.credit.license} · {item.credit.author ?? item.credit.source}</a>}
                <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                  <PhotoPicker size="sm" onFile={(file) => void upload(item, file)} busy={uploading === item.id} hasPhoto={Boolean(item.image_url)} />
                  <Button size="sm" variant="ghost" icon={<Search size={14} />} disabled={uploading === item.id} onClick={() => setFinding(item)}>Search online</Button>
                  {item.can_revert && <Button size="sm" variant="ghost" icon={<Undo2 size={14} />} onClick={() => void revert(item)}>Undo</Button>}
                  {item.image_url && (item.hidden
                    ? <Button size="sm" variant="ghost" icon={<Eye size={14} />} onClick={() => void setHidden(item, false)}>Show again</Button>
                    : <Button size="sm" variant="ghost" icon={<EyeOff size={14} />} onClick={() => void setHidden(item, true)}>Wrong product</Button>)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {finding && (
        <PhotoFinder
          product={[finding.name, finding.family ? `(${finding.family})` : ''].filter(Boolean).join(' ')}
          defaultQuery={searchTerms(finding)}
          onClose={() => setFinding(null)}
          onUse={async (imageUrl) => {
            await fetchAdmin(`/admin/photos/catalog/${finding.id}`, { method: 'PUT', body: JSON.stringify({ image_url: imageUrl }) });
            push(`New photo saved for ${finding.name}.`);
            void load();
          }}
        />
      )}
    </>
  );
}
