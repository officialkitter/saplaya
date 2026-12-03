'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, MessageCircleQuestion, PenLine, Star } from 'lucide-react';
import { storefrontRequest } from '@/lib/storefront-auth';
import { userFacingMessage } from '@/lib/user-facing-error';
import { Stars } from './Stars';

type Review = { id: string; author_name: string; rating: number; body: string; created_at: string };
type Enquiry = { id: string; author_name: string; question: string; answer: string | null; answered_at: string | null; created_at: string };
type Summary = { average: number; count: number; breakdown: number[] };
type Feedback = { summary: Summary; reviews: Review[]; enquiries: Enquiry[] };

const EMPTY: Feedback = { summary: { average: 0, count: 0, breakdown: [0, 0, 0, 0, 0] }, reviews: [], enquiries: [] };
const TABS = [
  { id: 'description', label: 'Description' },
  { id: 'overview', label: 'Overview' },
  { id: 'reviews', label: 'Reviews' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const inputClass = 'w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none transition focus:border-leaf focus:ring-2 focus:ring-leaf/20';

/**
 * Description, overview and reviews in tabs, the "Dukuduku" question slider and the review form.
 * Posts appear straight away (the API checks for spam); staff can hide them or answer questions.
 */
export function ProductFeedback({ productId, productName, description, overview, onSummary }: {
  productId: string;
  productName: string;
  description: string[];
  overview: { label: string; value: string }[];
  onSummary?: (summary: Summary) => void;
}) {
  const [feedback, setFeedback] = useState<Feedback>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<TabId>('description');
  const [replyOpen, setReplyOpen] = useState(false);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) return;
    const controller = new AbortController();
    fetch(`${apiUrl}/products/${encodeURIComponent(productId)}/feedback`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() as Promise<Feedback> : null))
      .then((body) => {
        if (body && Array.isArray(body.reviews) && Array.isArray(body.enquiries) && body.summary) {
          setFeedback(body);
          onSummary?.(body.summary);
        }
      })
      .catch(() => { /* Product page still works without reviews. */ })
      .finally(() => setLoaded(true));
    return () => controller.abort();
  }, [productId, onSummary]);

  // A link to #reviews (from the rating or the reviews ticker) opens the Reviews tab.
  useEffect(() => {
    const sync = () => { if (window.location.hash === '#reviews') setTab('reviews'); };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const addReview = (review: Review) => {
    setFeedback((current) => {
      const breakdown = [...current.summary.breakdown];
      breakdown[5 - review.rating] += 1;
      const count = current.summary.count + 1;
      const average = Math.round(((current.summary.average * current.summary.count + review.rating) / count) * 10) / 10;
      const summary = { average, count, breakdown };
      onSummary?.(summary);
      return { ...current, summary, reviews: [review, ...current.reviews] };
    });
  };

  return (
    <>
      <section id="reviews" className="scroll-mt-28 rounded-3xl border border-line bg-white shadow-soft">
        <div role="tablist" aria-label="Product information" className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-3 sm:px-6">
          {TABS.map((item) => (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`panel-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`-mb-px whitespace-nowrap rounded-t-xl border-b-2 px-4 py-3 text-sm font-extrabold transition ${tab === item.id ? 'border-leaf text-leaf-deep' : 'border-transparent text-ink-soft hover:text-ink'}`}
            >
              {item.label}{item.id === 'reviews' && feedback.summary.count > 0 ? ` (${feedback.summary.count})` : ''}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-8">
          {tab === 'description' && (
            <div id="panel-description" role="tabpanel" aria-labelledby="tab-description" className="max-w-3xl space-y-4 text-ink-soft">
              {description.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            </div>
          )}
          {tab === 'overview' && (
            <div id="panel-overview" role="tabpanel" aria-labelledby="tab-overview">
              <dl className="grid overflow-hidden rounded-2xl border border-line sm:grid-cols-2">
                {overview.map((row) => (
                  <div key={row.label} className="flex justify-between gap-4 border-b border-line px-4 py-3 text-sm odd:bg-milk/60 sm:[&:nth-last-child(-n+2)]:border-b-0">
                    <dt className="font-semibold text-ink-soft">{row.label}</dt>
                    <dd className="text-right font-extrabold text-ink">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {tab === 'reviews' && (
            <div id="panel-reviews" role="tabpanel" aria-labelledby="tab-reviews" className="grid gap-8 lg:grid-cols-[260px_1fr]">
              <RatingSummary summary={feedback.summary} />
              <div>
                {!loaded ? (
                  <p className="text-sm text-ink-soft">Loading reviews…</p>
                ) : feedback.reviews.length ? (
                  <ul className="space-y-4">
                    {feedback.reviews.map((review) => (
                      <li key={review.id} className="rounded-2xl border border-line p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-leaf-soft font-extrabold text-leaf-deep">{review.author_name.slice(0, 1).toUpperCase()}</span>
                            <span className="font-extrabold text-ink">{review.author_name}</span>
                          </span>
                          <span className="flex items-center gap-2 text-xs text-ink-mute">
                            <Stars value={review.rating} size={14} />
                            {dateLabel(review.created_at)}
                          </span>
                        </div>
                        <p className="mt-2 whitespace-pre-line text-sm text-ink-soft">{review.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-soft">No reviews yet. Bought {productName}? Tell other shoppers how it was.</p>
                )}
                <button
                  type="button"
                  aria-expanded={replyOpen}
                  aria-controls="leave-a-reply"
                  onClick={() => setReplyOpen((open) => !open)}
                  className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-leaf px-5 font-extrabold text-leaf-deep hover:bg-leaf-soft"
                >
                  <PenLine size={18} aria-hidden /> {replyOpen ? 'Close' : 'Leave a reply'}
                </button>
                {replyOpen && (
                  <ReviewForm
                    productId={productId}
                    onPosted={(review) => {
                      addReview(review);
                      setReplyOpen(false);
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <Dukuduku productId={productId} productName={productName} enquiries={feedback.enquiries} onPosted={(enquiry) => setFeedback((current) => ({ ...current, enquiries: [enquiry, ...current.enquiries] }))} />
    </>
  );
}

function RatingSummary({ summary }: { summary: Summary }) {
  return (
    <div className="rounded-2xl bg-milk p-5">
      <p className="font-display text-4xl font-extrabold text-ink">{summary.count ? summary.average.toFixed(1) : '–'}</p>
      <Stars value={summary.average} size={18} />
      <p className="mt-1 text-sm text-ink-soft">{summary.count} {summary.count === 1 ? 'review' : 'reviews'}</p>
      <ul className="mt-4 space-y-1.5">
        {summary.breakdown.map((value, index) => {
          const stars = 5 - index;
          const share = summary.count ? Math.round((value / summary.count) * 100) : 0;
          return (
            <li key={stars} className="flex items-center gap-2 text-xs font-bold text-ink-soft">
              <span className="w-3">{stars}</span>
              <Star size={12} aria-hidden className="fill-sun text-sun" />
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                <span className="block h-full rounded-full bg-sun" style={{ width: `${share}%` }} />
              </span>
              <span className="w-8 text-right">{value}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ReviewForm({ productId, onPosted }: { productId: string; onPosted: (review: Review) => void }) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!rating) {
      setError('Choose a star rating.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await storefrontRequest<{ review?: Review }>(`/products/${encodeURIComponent(productId)}/reviews`, { name, rating, body, website });
      if (result.review) onPosted(result.review);
    } catch (caught) {
      setError(userFacingMessage(caught, 'Your review could not be posted. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form id="leave-a-reply" onSubmit={submit} className="mt-4 space-y-4 rounded-2xl border border-line p-5">
      <h3 className="font-display text-lg font-extrabold text-ink">Leave a reply</h3>
      <div>
        <p id="rating-label" className="text-sm font-bold text-ink">Your rating</p>
        <div role="radiogroup" aria-labelledby="rating-label" className="mt-1 flex gap-1" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`}
              onMouseEnter={() => setHover(value)}
              onClick={() => setRating(value)}
              className="rounded p-0.5"
            >
              <Star size={26} aria-hidden className={(hover || rating) >= value ? 'fill-sun text-sun' : 'fill-line text-line'} />
            </button>
          ))}
        </div>
      </div>
      <label className="block text-sm font-bold text-ink">
        Your review
        <textarea required minLength={3} maxLength={1000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} className={`${inputClass} mt-1`} placeholder="How fresh was it? How was the delivery?" />
      </label>
      <label className="block text-sm font-bold text-ink">
        Your name
        <input required minLength={2} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className={`${inputClass} mt-1`} />
      </label>
      <p className="text-xs text-ink-mute">Only your first name and initial are shown. Please do not include links.</p>
      <input type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={website} onChange={(event) => setWebsite(event.target.value)} name="website" />
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center rounded-full bg-leaf px-6 font-extrabold text-white hover:bg-leaf-deep disabled:opacity-60">
        {busy ? 'Posting…' : 'Post review'}
      </button>
    </form>
  );
}

/** "Dukuduku": a sliding row of shoppers' questions with staff answers, plus a form to ask one. */
function Dukuduku({ productId, productName, enquiries, onPosted }: {
  productId: string;
  productName: string;
  enquiries: Enquiry[];
  onPosted: (enquiry: Enquiry) => void;
}) {
  const track = useRef<HTMLUListElement>(null);
  const [name, setName] = useState('');
  const [question, setQuestion] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);

  const scroll = useCallback((direction: 1 | -1) => {
    const element = track.current;
    if (!element) return;
    element.scrollBy({ left: direction * Math.max(280, element.clientWidth * 0.8), behavior: 'smooth' });
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await storefrontRequest<{ enquiry?: Enquiry }>(`/products/${encodeURIComponent(productId)}/enquiries`, { name, question, website });
      if (result.enquiry) onPosted(result.enquiry);
      setQuestion('');
      setMessage({ tone: 'good', text: 'Thanks. Your question is posted and our team will answer it here.' });
    } catch (caught) {
      setMessage({ tone: 'bad', text: userFacingMessage(caught, 'Your question could not be posted. Please try again.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="dukuduku-title" className="rounded-3xl border border-line bg-white p-5 shadow-soft sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wide text-leaf-deep">Dukuduku</p>
          <h2 id="dukuduku-title" className="font-display text-2xl font-extrabold text-ink">Questions about {productName}</h2>
        </div>
        {enquiries.length > 1 && (
          <div className="flex gap-2">
            <button type="button" onClick={() => scroll(-1)} aria-label="Previous questions" className="grid h-10 w-10 place-items-center rounded-full border-2 border-line hover:border-leaf"><ChevronLeft size={18} aria-hidden /></button>
            <button type="button" onClick={() => scroll(1)} aria-label="More questions" className="grid h-10 w-10 place-items-center rounded-full border-2 border-line hover:border-leaf"><ChevronRight size={18} aria-hidden /></button>
          </div>
        )}
      </div>

      {enquiries.length ? (
        <ul ref={track} className="mt-5 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]">
          {enquiries.map((enquiry) => (
            <li key={enquiry.id} className="w-[85%] shrink-0 snap-start rounded-2xl bg-milk p-4 sm:w-[320px]">
              <p className="flex items-start gap-2 font-bold text-ink">
                <MessageCircleQuestion size={18} aria-hidden className="mt-0.5 shrink-0 text-leaf-deep" />
                <span>{enquiry.question}</span>
              </p>
              <p className="mt-1 text-xs text-ink-mute">{enquiry.author_name} · {dateLabel(enquiry.created_at)}</p>
              {enquiry.answer ? (
                <p className="mt-3 rounded-xl bg-white p-3 text-sm text-ink-soft"><strong className="text-leaf-deep">Saplaya: </strong>{enquiry.answer}</p>
              ) : (
                <p className="mt-3 text-xs font-bold text-ink-mute">Waiting for an answer from our team.</p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-ink-soft">No questions yet. Ask about freshness, sizes, packaging or delivery.</p>
      )}

      <form onSubmit={submit} className="mt-6 grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
        <label className="block text-sm font-bold text-ink">
          Your question
          <input required minLength={3} maxLength={600} value={question} onChange={(event) => setQuestion(event.target.value)} className={`${inputClass} mt-1`} placeholder="e.g. Can I get it sorted by size?" />
        </label>
        <label className="block text-sm font-bold text-ink">
          Your name
          <input required minLength={2} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className={`${inputClass} mt-1`} />
        </label>
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={website} onChange={(event) => setWebsite(event.target.value)} name="website" />
        <button type="submit" disabled={busy} className="min-h-12 rounded-full bg-leaf px-6 font-extrabold text-white hover:bg-leaf-deep disabled:opacity-60">
          {busy ? 'Sending…' : 'Ask'}
        </button>
      </form>
      {message && <p role={message.tone === 'bad' ? 'alert' : 'status'} className={`mt-3 text-sm font-bold ${message.tone === 'bad' ? 'text-red-700' : 'text-leaf-deep'}`}>{message.text}</p>}
    </section>
  );
}
