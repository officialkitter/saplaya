'use client';

import { Check, Copy, MessageSquareText, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/format';
import { api, OfflineError } from './api';
import { Field, Notice, inputClass } from './ui';

/** Common languages first; any other ISO 639-1 code can be typed. */
const LANGUAGES: { code: string; label: string }[] = [
  { code: 'auto', label: 'Customer’s language' },
  { code: 'en', label: 'English' }, { code: 'sw', label: 'Swahili' }, { code: 'fr', label: 'French' },
  { code: 'ar', label: 'Arabic' }, { code: 'pt', label: 'Portuguese' }, { code: 'es', label: 'Spanish' },
  { code: 'hi', label: 'Hindi' }, { code: 'gu', label: 'Gujarati' }, { code: 'zh', label: 'Chinese' },
  { code: 'so', label: 'Somali' }, { code: 'am', label: 'Amharic' }, { code: 'rw', label: 'Kinyarwanda' },
  { code: 'lg', label: 'Luganda' }, { code: 'other', label: 'Other…' },
];

const label = (code: string) => {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
};

/** Phone digits for wa.me and sms: links (Tanzanian 0… numbers become +255…). */
function phoneDigits(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('0') ? `255${digits.slice(1)}` : digits;
}

export function MessageComposer({ quoteId, phone }: { quoteId: string; phone: string }) {
  const [choice, setChoice] = useState('auto');
  const [custom, setCustom] = useState('');
  const [text, setText] = useState('');
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);

  const wanted = choice === 'other' ? custom.trim().toLowerCase() : choice === 'auto' ? undefined : choice;

  useEffect(() => {
    if (choice === 'other' && !/^[a-z]{2,3}$/.test(custom.trim().toLowerCase())) return;
    let live = true;
    setBusy(true);
    setNote('');
    api<{ text: string; language: string; requested: string; translated: boolean }>(`/eoffice/quotes/${quoteId}/message`, { method: 'POST', body: wanted ? { language: wanted } : {} })
      .then((result) => {
        if (!live) return;
        setText(result.text);
        setLanguage(result.language);
        if (result.requested !== result.language) setNote(`${label(result.requested)} was not available just now, so this is in English.`);
      })
      .catch((error) => { if (live) setNote(error instanceof OfflineError ? 'Writing the message needs a connection.' : (error as Error).message); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [quoteId, choice, custom, wanted]);

  const digits = phoneDigits(phone);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const action = 'inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-[14px] px-4 font-bold transition active:scale-[0.98]';

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Language">
          <select value={choice} onChange={(event) => setChoice(event.target.value)} className={inputClass()}>
            {LANGUAGES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
          </select>
        </Field>
        {choice === 'other' && (
          <Field label="Language code">
            <input value={custom} onChange={(event) => setCustom(event.target.value)} maxLength={3} placeholder="e.g. de" className={cn(inputClass(), 'sm:w-28')} />
          </Field>
        )}
      </div>
      <Field label={language ? `Message (${label(language)})` : 'Message'}>
        <textarea dir="auto" value={busy ? 'Writing…' : text} readOnly={busy} onChange={(event) => setText(event.target.value)} rows={9} className={cn(inputClass(), 'resize-y font-mono text-[14px] leading-relaxed')} />
      </Field>
      {note && <Notice tone="sun">{note}</Notice>}
      <div className="flex flex-wrap gap-2">
        <a aria-disabled={busy || !text} href={`sms:+${digits}?body=${encodeURIComponent(text)}`} className={cn(action, 'bg-[#2E7D32] text-white', (busy || !text) && 'pointer-events-none opacity-50')}>
          <MessageSquareText size={18} /> Send as text (SMS)
        </a>
        <a aria-disabled={busy || !text} href={`https://wa.me/${digits}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={cn(action, 'bg-[#FFD54F] text-[#13201A]', (busy || !text) && 'pointer-events-none opacity-50')}>
          <Send size={18} /> WhatsApp
        </a>
        <button type="button" disabled={busy || !text} onClick={() => void copy()} className={cn(action, 'border-[1.5px] border-[#13201A]/20 bg-white disabled:opacity-50')}>
          {copied ? <Check size={18} /> : <Copy size={18} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
