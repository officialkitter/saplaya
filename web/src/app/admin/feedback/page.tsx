'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, MessageCircleQuestion, RefreshCw, Send, Star } from 'lucide-react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Fields';
import { fetchAdmin } from '@/lib/supabase';
import { useToast } from '@/lib/store';
import { userFacingMessage } from '@/lib/user-facing-error';

type ProductRef = { name?: string } | { name?: string }[] | null;
type ReviewRow = { id: string; product_id: string; author_name: string; rating: number; body: string; hidden: boolean; created_at: string; products: ProductRef };
type EnquiryRow = { id: string; product_id: string; author_name: string; question: string; answer: string | null; answered_at: string | null; hidden: boolean; created_at: string; products: ProductRef };

function productName(ref: ProductRef) {
  const row = Array.isArray(ref) ? ref[0] : ref;
  return row?.name ?? 'Product';
}

function when(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Staff view of product reviews and Dukuduku questions: hide anything unsuitable, answer questions. */
export default function FeedbackPage() {
  return (
    <Guarded perm="catalog.manage">
      <FeedbackModeration />
    </Guarded>
  );
}

function FeedbackModeration() {
  const push = useToast((state) => state.push);
  const [tab, setTab] = useState<'enquiries' | 'reviews'>('enquiries');
  const [unansweredOnly, setUnansweredOnly] = useState(true);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [reviewResult, enquiryResult] = await Promise.all([
        fetchAdmin<{ items: ReviewRow[] }>('/admin/feedback/reviews'),
        fetchAdmin<{ items: EnquiryRow[] }>(`/admin/feedback/enquiries${unansweredOnly ? '?unanswered=true' : ''}`),
      ]);
      setReviews(reviewResult.items);
      setEnquiries(enquiryResult.items);
    } catch (error) {
      push(userFacingMessage(error, 'Could not load reviews and questions.'), 'bad');
    } finally {
      setLoading(false);
    }
  }, [push, unansweredOnly]);

  useEffect(() => { void load(); }, [load]);

  async function update(kind: 'reviews' | 'enquiries', id: string, body: { hidden?: boolean; answer?: string | null }) {
    try {
      await fetchAdmin(`/admin/feedback/${kind}/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (kind === 'reviews') {
        setReviews((rows) => rows.map((row) => (row.id === id ? { ...row, ...body } as ReviewRow : row)));
      } else {
        setEnquiries((rows) => rows.map((row) => (row.id === id
          ? { ...row, ...body, answered_at: body.answer ? new Date().toISOString() : row.answered_at } as EnquiryRow
          : row)));
      }
      push(body.answer !== undefined ? 'Answer posted.' : body.hidden ? 'Hidden from the shop.' : 'Shown in the shop again.');
    } catch (error) {
      push(userFacingMessage(error, 'Could not save that change.'), 'bad');
    }
  }

  const tabClass = (active: boolean) => `rounded-full px-4 py-2 text-sm font-extrabold transition ${active ? 'bg-leaf text-white' : 'bg-white text-ink-soft ring-1 ring-line hover:text-ink'}`;

  return (
    <>
      <PageHeader
        title="Reviews and questions"
        subtitle="Posts appear in the shop straight away after spam checks. Hide anything unsuitable and answer shoppers' questions (Dukuduku)."
        actions={<Button variant="soft" icon={<RefreshCw size={18} />} onClick={() => load()}>Refresh</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" className={tabClass(tab === 'enquiries')} onClick={() => setTab('enquiries')}>Questions ({enquiries.length})</button>
        <button type="button" className={tabClass(tab === 'reviews')} onClick={() => setTab('reviews')}>Reviews ({reviews.length})</button>
        {tab === 'enquiries' && (
          <label className="ml-2 inline-flex items-center gap-2 text-sm font-bold text-ink-soft">
            <input type="checkbox" checked={unansweredOnly} onChange={(event) => setUnansweredOnly(event.target.checked)} />
            Unanswered only
          </label>
        )}
      </div>

      {loading ? (
        <Panel><p className="text-sm text-ink-soft">Loading…</p></Panel>
      ) : tab === 'enquiries' ? (
        <div className="space-y-4">
          {!enquiries.length && <Panel><p className="text-sm text-ink-soft">{unansweredOnly ? 'Every question has an answer.' : 'No questions yet.'}</p></Panel>}
          {enquiries.map((row) => (
            <Panel key={row.id} className={row.hidden ? 'opacity-60' : undefined}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/products/${row.product_id}`} target="_blank" className="text-xs font-extrabold uppercase tracking-wide text-leaf-deep hover:underline">{productName(row.products)}</Link>
                  <p className="mt-1 flex items-start gap-2 font-bold text-ink"><MessageCircleQuestion size={18} className="mt-0.5 shrink-0 text-leaf-deep" />{row.question}</p>
                  <p className="mt-1 text-xs text-ink-mute">{row.author_name} · {when(row.created_at)}{row.hidden ? ' · Hidden' : ''}</p>
                </div>
                <Button size="sm" variant="ghost" icon={row.hidden ? <Eye size={16} /> : <EyeOff size={16} />} onClick={() => update('enquiries', row.id, { hidden: !row.hidden })}>
                  {row.hidden ? 'Show' : 'Hide'}
                </Button>
              </div>
              {row.answer && <p className="mt-3 rounded-xl bg-leaf-soft p-3 text-sm text-ink"><strong className="text-leaf-deep">Answer: </strong>{row.answer}</p>}
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                <Textarea
                  rows={2}
                  maxLength={1000}
                  aria-label={`Answer to: ${row.question}`}
                  placeholder={row.answer ? 'Edit the answer' : 'Write an answer'}
                  value={drafts[row.id] ?? ''}
                  onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: event.target.value }))}
                  className="flex-1"
                />
                <Button
                  size="sm"
                  icon={<Send size={16} />}
                  disabled={!(drafts[row.id] ?? '').trim()}
                  onClick={async () => {
                    await update('enquiries', row.id, { answer: (drafts[row.id] ?? '').trim() });
                    setDrafts((current) => ({ ...current, [row.id]: '' }));
                  }}
                >
                  {row.answer ? 'Update answer' : 'Post answer'}
                </Button>
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {!reviews.length && <Panel><p className="text-sm text-ink-soft">No reviews yet.</p></Panel>}
          {reviews.map((row) => (
            <Panel key={row.id} className={row.hidden ? 'opacity-60' : undefined}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/products/${row.product_id}`} target="_blank" className="text-xs font-extrabold uppercase tracking-wide text-leaf-deep hover:underline">{productName(row.products)}</Link>
                  <p className="mt-1 flex items-center gap-0.5" aria-label={`${row.rating} out of 5`}>
                    {[1, 2, 3, 4, 5].map((value) => <Star key={value} size={14} className={value <= row.rating ? 'fill-sun text-sun' : 'fill-line text-line'} />)}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-sm text-ink">{row.body}</p>
                  <p className="mt-1 text-xs text-ink-mute">{row.author_name} · {when(row.created_at)}{row.hidden ? ' · Hidden' : ''}</p>
                </div>
                <Button size="sm" variant="ghost" icon={row.hidden ? <Eye size={16} /> : <EyeOff size={16} />} onClick={() => update('reviews', row.id, { hidden: !row.hidden })}>
                  {row.hidden ? 'Show' : 'Hide'}
                </Button>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
