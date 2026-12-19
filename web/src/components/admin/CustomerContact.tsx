'use client';

import { Check, Copy, MessageSquareText, Phone, Send } from 'lucide-react';
import { useState } from 'react';
import { Field, Select } from '@/components/ui/Fields';
import { MESSAGE_LANGUAGES, languageName, smsLink, telLink, whatsappLink } from '@/lib/contact';
import { cn } from '@/lib/format';
import { fetchAdmin } from '@/lib/supabase';
import { userFacingMessage } from '@/lib/user-facing-error';

const KINDS = [
  { value: 'summary', label: 'Order summary' },
  { value: 'packing', label: 'We are packing it' },
  { value: 'on_the_way', label: 'On the way' },
  { value: 'delivered', label: 'Delivered, thank you' },
  { value: 'call_back', label: 'We tried to call' },
] as const;

/** Call, SMS or WhatsApp the customer about one order, in their language. Platform staff only. */
export function CustomerContact({ supplierOrderId, phone, name }: { supplierOrderId: string; phone: string; name: string }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]['value']>('summary');
  const [language, setLanguage] = useState('en');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const usable = phone.replace(/\D/g, '').length >= 7;

  const write = async () => {
    setBusy(true);
    setNote('');
    try {
      const result = await fetchAdmin<{ text: string; language: string; translated: boolean; requested: string }>(
        `/admin/supplier-orders/${supplierOrderId}/message`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, language }) },
      );
      setText(result.text);
      if (result.requested !== 'en' && !result.translated) setNote(`Translation to ${languageName(result.requested)} is not available right now, so this is in English.`);
    } catch (error) {
      setNote(userFacingMessage(error, 'Could not write the message. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { setNote('Copy is blocked here. Select the text and copy it by hand.'); }
  };

  const action = 'inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-extrabold transition';
  const off = !text || busy;

  return (
    <section aria-labelledby="contact-customer" className="rounded-3xl bg-white p-4 shadow-soft sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 id="contact-customer" className="font-display text-lg font-extrabold">Contact the customer</h3>
          <p className="truncate text-sm text-ink-soft">{name} · {usable ? phone : 'No phone number on this order'}</p>
        </div>
        {usable && <a href={telLink(phone)} className={cn(action, 'flex-none border-2 border-leaf/40 text-leaf-deep hover:bg-leaf-soft')}><Phone size={17} aria-hidden /> Call</a>}
      </div>
      {usable && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Message"><Select value={kind} onChange={(event) => { setKind(event.target.value as typeof kind); setText(''); }}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select></Field>
            <Field label="Language"><Select value={language} onChange={(event) => { setLanguage(event.target.value); setText(''); }}>{MESSAGE_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></Field>
          </div>
          {!text ? (
            <button type="button" onClick={() => void write()} disabled={busy} className={cn(action, 'w-full bg-ink text-white hover:bg-leaf-deep disabled:opacity-60')}>
              <MessageSquareText size={17} aria-hidden /> {busy ? 'Writing…' : 'Write the message'}
            </button>
          ) : (
            <>
              <label className="block">
                <span className="sr-only">Message text</span>
                <textarea dir="auto" value={text} onChange={(event) => setText(event.target.value)} rows={7} className="w-full resize-y rounded-2xl border border-line bg-milk/50 p-3 text-[15px] leading-relaxed focus:border-leaf focus:outline-none focus:ring-4 focus:ring-leaf/15" />
              </label>
              <div className="flex flex-wrap gap-2">
                <a aria-disabled={off} href={smsLink(phone, text)} className={cn(action, 'bg-leaf text-white hover:bg-leaf-deep', off && 'pointer-events-none opacity-50')}><MessageSquareText size={17} aria-hidden /> Send SMS</a>
                <a aria-disabled={off} href={whatsappLink(phone, text)} target="_blank" rel="noreferrer" className={cn(action, 'bg-sun text-ink hover:brightness-95', off && 'pointer-events-none opacity-50')}><Send size={17} aria-hidden /> WhatsApp</a>
                <button type="button" disabled={off} onClick={() => void copy()} className={cn(action, 'border border-line bg-white text-ink hover:border-leaf disabled:opacity-50')}>{copied ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />} {copied ? 'Copied' : 'Copy'}</button>
              </div>
            </>
          )}
          {note && <p role="status" className="rounded-xl bg-sun-soft px-3 py-2 text-sm text-ink">{note}</p>}
        </div>
      )}
    </section>
  );
}
