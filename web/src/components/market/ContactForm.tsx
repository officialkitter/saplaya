'use client';

import { CheckCircle2, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { CountryCodePicker } from '@/components/CountryCodePicker';
import { Field, Input, Select, Textarea } from '@/components/ui/Fields';
import { CONTACT_TOPICS, type ContactTopic } from '@/lib/contact-config';
import { useCustomerSession } from '@/lib/customer-session';
import { toE164 } from '@/lib/display';

type Status = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string; field?: string };

export function ContactForm({ source = 'app' }: { source?: 'www' | 'app' }) {
  const { profile } = useCustomerSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [dial, setDial] = useState('+255');
  const [phone, setPhone] = useState('');
  const [topic, setTopic] = useState<ContactTopic>('order');
  const [orderRef, setOrderRef] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  useEffect(() => {
    if (!profile) return;
    setName((current) => current || profile.full_name || '');
    setEmail((current) => current || profile.email || '');
    setPhone((current) => current || profile.phone || '');
  }, [profile]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) {
      setStatus({ kind: 'error', message: 'Messages can’t be sent right now. Please email us instead.' });
      return;
    }
    const phoneE164 = phone.trim() ? toE164(dial, phone) : '';
    if (!email.trim() && !phoneE164) {
      setStatus({ kind: 'error', message: 'Add an email or phone number so we can reply.', field: 'email' });
      return;
    }
    setStatus({ kind: 'sending' });
    try {
      const response = await fetch(`${apiUrl}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name, email, phone: phoneE164, topic, message, source, website,
          order_ref: topic === 'order' ? orderRef : '',
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; field?: string };
      if (!response.ok) {
        setStatus({ kind: 'error', message: result.error ?? 'We could not send your message. Please try again.', field: result.field });
        return;
      }
      setStatus({ kind: 'sent' });
    } catch {
      setStatus({ kind: 'error', message: 'You seem to be offline. Check your connection and try again.' });
    }
  };

  if (status.kind === 'sent') {
    return (
      <div role="status" className="rounded-3xl border border-line bg-white p-6 text-center">
        <CheckCircle2 size={36} aria-hidden className="mx-auto text-leaf" />
        <p className="mt-3 font-display text-xl font-extrabold">Message sent</p>
        <p className="mt-1 text-ink-soft">Thanks, {name.split(/\s+/)[0] || 'friend'}. Our team will reply by {email ? 'email' : 'phone'} as soon as we can.</p>
        <button type="button" onClick={() => { setMessage(''); setOrderRef(''); setStatus({ kind: 'idle' }); }} className="mt-4 min-h-11 rounded-2xl border border-line px-4 font-bold text-ink hover:border-leaf">Send another message</button>
      </div>
    );
  }

  const fieldError = (field: string) => (status.kind === 'error' && status.field === field ? status.message : undefined);

  return (
    <form onSubmit={(event) => void submit(event)} className="relative space-y-4 rounded-3xl border border-line bg-white p-5 sm:p-6">
      <Field label="Your name" error={fieldError('name')}>
        <Input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} autoComplete="name" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Email" hint="Email or phone, so we can reply." error={fieldError('email')}>
          <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={200} autoComplete="email" />
        </Field>
        <div>
          <span className="mb-1.5 block text-[15px] font-bold text-ink" id="contact-phone-label">Phone</span>
          <div className="flex gap-2">
            {!phone.startsWith('+') && <div className="w-32 shrink-0"><CountryCodePicker value={dial} onChange={setDial} /></div>}
            <Input type="tel" inputMode="tel" aria-labelledby="contact-phone-label" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel-national" placeholder="712 345 678" />
          </div>
          {fieldError('phone') && <span className="mt-1 block text-sm font-semibold text-[#C62828]">{fieldError('phone')}</span>}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What is it about?">
          <Select value={topic} onChange={(event) => setTopic(event.target.value as ContactTopic)}>
            {CONTACT_TOPICS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
        </Field>
        {topic === 'order' && (
          <Field label="Order number (optional)" hint="Shown on your order, e.g. 3F9A12BC.">
            <Input value={orderRef} onChange={(event) => setOrderRef(event.target.value)} maxLength={40} />
          </Field>
        )}
      </div>
      <Field label="Message" error={fieldError('message')}>
        <Textarea value={message} onChange={(event) => setMessage(event.target.value)} required minLength={10} maxLength={3000} rows={5} />
      </Field>
      {/* Honeypot: hidden from people and assistive tech. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
      </div>
      {status.kind === 'error' && !status.field && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{status.message}</p>}
      {status.kind === 'error' && status.field && <p role="alert" className="sr-only">{status.message}</p>}
      <button type="submit" disabled={status.kind === 'sending'} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-leaf px-6 font-bold text-white hover:bg-leaf-deep disabled:opacity-60">
        <Send size={18} aria-hidden /> {status.kind === 'sending' ? 'Sending…' : 'Send message'}
      </button>
    </form>
  );
}
