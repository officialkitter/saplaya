'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ExternalLink, Search, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Fields';
import { fetchAdmin } from '@/lib/supabase';
import { useToast } from '@/lib/store';
import { userFacingMessage } from '@/lib/user-facing-error';

export type PhotoCandidate = {
  id: string;
  source: 'Wikimedia Commons' | 'Openverse';
  title: string;
  author: string | null;
  license: string;
  license_url: string | null;
  page_url: string;
  image_url: string;
  thumb_url: string;
  width: number | null;
  height: number | null;
  check: { white_border: number } | null;
  same_product: boolean | null;
  ai_score: number | null;
  ai_note: string | null;
};

/**
 * Finds open-licence photos of a product (Wikimedia Commons and Openverse), ranked by Claude for
 * "is this exactly the product, alone, on white", and prepares the chosen one: white background,
 * trimmed, sized, with its credit kept. The admin decides; nothing changes without "Use this photo".
 */
export function PhotoFinder({ product, defaultQuery, onClose, onUse }: {
  product: string;
  defaultQuery: string;
  onClose: () => void;
  /** Receives the prepared photo's address; the caller saves it where it belongs. */
  onUse: (imageUrl: string) => Promise<void>;
}) {
  const push = useToast((state) => state.push);
  const [query, setQuery] = useState(defaultQuery);
  const [results, setResults] = useState<PhotoCandidate[] | null>(null);
  const [ai, setAi] = useState(false);
  const [searching, setSearching] = useState(false);
  const [using, setUsing] = useState<string | null>(null);

  const search = async () => {
    if (query.trim().length < 2) return;
    setSearching(true);
    setResults(null);
    try {
      const found = await fetchAdmin<{ ai: boolean; candidates: PhotoCandidate[] }>('/admin/photos/find', {
        method: 'POST',
        body: JSON.stringify({ query: query.trim(), product }),
      });
      setResults(found.candidates);
      setAi(found.ai);
    } catch (error) {
      push(userFacingMessage(error, 'Photo search is unavailable right now.'), 'bad');
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => { void search(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !using) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, using]);

  const use = async (candidate: PhotoCandidate) => {
    setUsing(candidate.id);
    try {
      const prepared = await fetchAdmin<{ image_url: string }>('/admin/photos/prepare', {
        method: 'POST',
        body: JSON.stringify({
          image_url: candidate.image_url,
          credit: {
            source: candidate.source, title: candidate.title, author: candidate.author,
            license: candidate.license, license_url: candidate.license_url, page_url: candidate.page_url,
          },
        }),
      });
      await onUse(prepared.image_url);
      onClose();
    } catch (error) {
      push(userFacingMessage(error, 'Could not use this photo. Try another one.'), 'bad');
    } finally {
      setUsing(null);
    }
  };

  const best = results?.[0]?.same_product ? results[0].id : null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`Find a photo for ${product}`}>
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-lift sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-line p-4 sm:p-5">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-extrabold">Find a photo</h2>
            <p className="truncate text-sm text-ink-soft">{product}</p>
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(using)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-leaf-soft" aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <form className="flex gap-2 p-4 sm:px-5" onSubmit={(event) => { event.preventDefault(); void search(); }}>
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. red apple" aria-label="Search photos" className="flex-1" />
          <Button type="submit" icon={<Search size={16} />} disabled={searching}>{searching ? 'Searching…' : 'Search'}</Button>
        </form>
        <div className="flex-1 overflow-y-auto px-4 pb-4 sm:px-5">
          {ai && <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-leaf-deep"><ShieldCheck size={15} /> Checked by AI: right product, alone, on white come first.</p>}
          {searching && <p className="py-10 text-center text-ink-soft">Looking through open photo libraries…</p>}
          {results && !results.length && !searching && <p className="py-10 text-center text-ink-soft">No usable photos found. Try a simpler search, e.g. only the product name.</p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {results?.map((candidate) => (
              <div key={candidate.id} className={`flex flex-col overflow-hidden rounded-2xl border-2 ${candidate.id === best ? 'border-leaf' : 'border-line'} ${candidate.same_product === false ? 'opacity-60' : ''}`}>
                <div className="relative aspect-square bg-white">
                  {/* External thumbnails are shown as they are; the chosen photo is cleaned on our server. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={candidate.thumb_url} alt={candidate.title} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" />
                  {candidate.id === best && (
                    <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-leaf px-2.5 py-1 text-xs font-extrabold text-white"><CheckCircle2 size={13} /> Best match</span>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-2.5 text-xs">
                  {candidate.ai_note && <p className="font-bold text-ink">{candidate.same_product === false ? 'Not this product: ' : ''}{candidate.ai_note}</p>}
                  <p className="text-ink-soft">
                    {candidate.width && candidate.height ? `${candidate.width}×${candidate.height} · ` : ''}
                    {candidate.check ? `${candidate.check.white_border}% white edge` : ''}
                  </p>
                  <a href={candidate.page_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-ink-soft underline">
                    {candidate.license} · {candidate.author ?? candidate.source} <ExternalLink size={11} />
                  </a>
                  <Button size="sm" className="mt-auto" variant={candidate.id === best ? 'primary' : 'soft'} disabled={Boolean(using)} onClick={() => void use(candidate)}>
                    {using === candidate.id ? 'Preparing…' : 'Use this photo'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-ink-mute">
            Only photos whose licence allows business use and editing are shown. The photographer and licence are credited under the photo in the shop.
            A photo of your own produce is always better: upload one in the catalog whenever you can.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
