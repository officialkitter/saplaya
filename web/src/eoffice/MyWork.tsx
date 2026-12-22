'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { BellOff, BellRing, BookOpenCheck, Check, Copy, Download, FileSignature, FileText, GraduationCap, Mail, MessageCircle, Printer, Share2, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { cn } from '@/lib/format';
import { cachedGet, send, useCached, type Hub, type Me } from './api';
import { sentence } from './audit-story';
import s from './eoffice.module.css';
import { AREAS, NOTE_KINDS, longDay, periodFor, periodTitle, reportText, type Daybook, type JobProfile, type MetricKey, type NoteKind, type Period, type PeriodKind, type WorkNote } from './job';
import { time } from './Overview';
import { REMINDERS_OFF_KEY, REPORT_DONE_KEY } from './reminders';
import { MOMENTS, checklist, lessonsFor, momentNow, paperText, papersFor, tipOfTheDay, type Moment, type PaperSpec } from './tutor';
import { Btn, Card, Chip, Empty, Field, Notice, Seg, Sheet, Title, inputClass } from './ui';

const PENDING_KEY = 'saplaya.eoffice.pending-notes';
const checksKey = (day: string) => `saplaya.eoffice.checks.${day}`;

function readJson<T>(key: string, fallback: T): T {
  try { const raw = window.localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw) as T; } catch { return fallback; }
}
function writeJson(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}
const readPending = () => readJson<WorkNote[]>(PENDING_KEY, []);
const writePending = (notes: WorkNote[]) => writeJson(PENDING_KEY, notes.slice(-200));

/** Inside the eOffice Android app: version 1.3+ shares through the phone; files and printing are not available there. */
function appShell() {
  if (typeof navigator === 'undefined') return { inApp: false, nativeShare: false };
  const match = navigator.userAgent.match(/SaplayaEOfficeApp\/(\d+)\.(\d+)/);
  if (!match) return { inApp: false, nativeShare: false };
  const bridge = Boolean((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView);
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return { inApp: true, nativeShare: bridge && (major > 1 || (major === 1 && minor >= 3)) };
}

/** Share, WhatsApp, email, copy, download and print for any document the office writes. */
function ShareBar({ text, title, fileName, onNote }: { text: string; title: string; fileName: string; onNote: (message: string) => void }) {
  const shell = useMemo(appShell, []);
  const share = async () => {
    if (shell.nativeShare) {
      (window as unknown as { ReactNativeWebView: { postMessage: (data: string) => void } }).ReactNativeWebView.postMessage(JSON.stringify({ type: 'share', title, text }));
      return;
    }
    try {
      const file = new File([text], `${fileName}.txt`, { type: 'text/plain' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ title, text, files: [file] });
      else if (navigator.share) await navigator.share({ title, text });
      else { await navigator.clipboard.writeText(text); onNote('Copied. Paste it into your group chat or email.'); }
    } catch { /* the person closed the share sheet */ }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); onNote('Copied.'); } catch { onNote('Copy is blocked on this device. Use Share or Email instead.'); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${fileName}.txt` });
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const print = () => {
    const page = window.open('', '_blank');
    if (!page) { onNote('Allow pop-ups to print or save as PDF.'); return; }
    const escaped = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
    page.document.write(`<!doctype html><title>${fileName}</title><style>body{font:15px/1.55 Georgia,serif;margin:40px;color:#13201A}pre{white-space:pre-wrap;font:inherit}h1{font-size:13px;letter-spacing:.2em;color:#1B5E20}</style><h1>SAPLAYA</h1><pre>${escaped}</pre>`);
    page.document.close(); page.focus(); page.print();
  };
  const link = 'inline-flex min-h-[48px] items-center gap-2 rounded-full px-5 font-extrabold';
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {(!shell.inApp || shell.nativeShare) && <Btn onClick={() => void share()}><Share2 size={18} /> Share</Btn>}
      <a className={cn(link, 'bg-[#25D366] text-white')} href={`https://wa.me/?text=${encodeURIComponent(text.slice(0, 6000))}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> WhatsApp</a>
      <a className={cn(link, 'border border-[#13201A]/15 bg-white')} href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text.slice(0, 6000))}`}><Mail size={18} /> Email</a>
      <Btn tone="ghost" onClick={() => void copy()}><Copy size={18} /> Copy</Btn>
      {!shell.inApp && <Btn tone="ghost" onClick={download}><Download size={18} /> Download</Btn>}
      {!shell.inApp && <Btn tone="ghost" onClick={print}><Printer size={18} /> Print or PDF</Btn>}
    </div>
  );
}

/** "Your role" card: what the office understood from the job title and description. */
export function RoleCard({ me, profile, compact = false }: { me: Me; profile: JobProfile; compact?: boolean }) {
  const next = compact ? checklist(profile, momentNow())[0] : null;
  return (
    <Card className="p-5">
      <p className="text-[12px] font-extrabold uppercase tracking-[0.18em] text-[#1B5E20]">Your role</p>
      <p className={cn(s.serif, 'mt-1 text-[24px] font-bold leading-tight')}>{me.job_title || me.role}</p>
      {me.department && <p className="text-[14px] text-[#3D4A42]">{me.department}</p>}
      {profile.areas.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{profile.areas.map((area) => <Chip key={area} tone="green">{AREAS[area].label}</Chip>)}</div>}
      {next && <p className="mt-3 text-[15px]"><span className="font-extrabold">Now: </span>{next.text}</p>}
      {!compact && profile.duties.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-[15px] text-[#13201A]">{profile.duties.map((duty) => <li key={duty}>{duty}</li>)}</ul>}
      {!compact && !me.job_description && (
        <p className="mt-3 text-[13px] text-[#3D4A42]">Your office is arranged from your title and permissions. An administrator can add your job description in Admin, Team management, so the guide fits your work more closely.</p>
      )}
    </Card>
  );
}

/** The tutor: the checklist for this part of the day, a tip, and short lessons for the job. */
function Guide({ profile, day, isToday }: { profile: JobProfile; day: string; isToday: boolean }) {
  const [moment, setMoment] = useState<Moment>(momentNow());
  const [checks, setChecks] = useState<string[]>([]);
  const [remindersOff, setRemindersOff] = useState(false);
  useEffect(() => { setChecks(readJson<string[]>(checksKey(day), [])); }, [day]);
  useEffect(() => { setRemindersOff(readJson<boolean>(REMINDERS_OFF_KEY, false)); }, []);
  const items = checklist(profile, moment);
  const toggle = (id: string) => {
    const next = checks.includes(`${moment}:${id}`) ? checks.filter((item) => item !== `${moment}:${id}`) : [...checks, `${moment}:${id}`];
    setChecks(next);
    writeJson(checksKey(day), next);
  };
  const lessons = lessonsFor(profile);
  const switchReminders = async () => {
    const off = !remindersOff;
    setRemindersOff(off);
    writeJson(REMINDERS_OFF_KEY, off);
    if (!off && typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission().catch(() => 'denied');
  };
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn(s.serif, 'flex items-center gap-2 text-[22px] font-bold')}><GraduationCap size={22} className="text-[#1B5E20]" /> Your guide</p>
        <button type="button" onClick={() => void switchReminders()} className={cn(s.glassPill, 'inline-flex min-h-[40px] items-center gap-2 px-3 text-[13px] font-extrabold')}>
          {remindersOff ? <BellOff size={16} /> : <BellRing size={16} className="text-[#1B5E20]" />} Reminders {remindersOff ? 'off' : 'on'}
        </button>
      </div>
      <p className="mt-2 rounded-[14px] bg-[#FFF6D6] px-4 py-3 text-[15px]"><span className="font-extrabold">Tip of the day: </span>{tipOfTheDay(profile, day)}</p>
      <div className="mt-3"><Seg label="Part of the day" value={moment} onChange={setMoment} options={MOMENTS.map((item) => ({ value: item.value, label: item.label }))} /></div>
      <ul className="mt-3 space-y-2">
        {items.map((item) => {
          const done = checks.includes(`${moment}:${item.id}`);
          return (
            <li key={item.id}>
              <button type="button" onClick={() => toggle(item.id)} aria-pressed={done} className={cn('flex w-full items-start gap-3 rounded-[14px] border p-3 text-left transition', done ? 'border-[#2E7D32] bg-[#E8F5E9]' : 'border-[#13201A]/10 bg-white')}>
                <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2', done ? 'border-[#2E7D32] bg-[#2E7D32] text-white' : 'border-[#13201A]/30')}>{done && <Check size={14} />}</span>
                <span className={cn('text-[15px]', done && 'text-[#3D4A42] line-through')}>{item.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!isToday && <p className="mt-2 text-[13px] text-[#3D4A42]">You are looking at {longDay(day)}. Ticks are kept for each day.</p>}
      {lessons.length > 0 && (
        <div className="mt-4">
          <p className="flex items-center gap-2 font-extrabold"><BookOpenCheck size={18} className="text-[#1B5E20]" /> Learn your job</p>
          <div className="mt-2 space-y-2">
            {lessons.map((lesson) => (
              <details key={lesson.title} className="rounded-[14px] border border-[#13201A]/10 bg-white p-3">
                <summary className="cursor-pointer font-bold">{lesson.title} <span className="font-normal text-[#3D4A42]">· {lesson.area}</span></summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-[15px]">{lesson.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              </details>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

/** Paperwork for the job: fill a form, then share, print or keep it in your notes. */
function Paperwork({ me, hub, profile, day, onSaved }: { me: Me; hub: Hub; profile: JobProfile; day: string; onSaved: () => void }) {
  const papers = papersFor(profile);
  const [open, setOpen] = useState<PaperSpec | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const text = open ? paperText(open, values, { name: me.name, title: me.job_title ?? me.role, mall: hub.name, date: longDay(day) }) : '';
  const keep = async () => {
    if (!open) return;
    try {
      const result = await send('Paperwork', '/eoffice/notes', 'POST', { hub_id: hub.id, day, kind: 'note', area: null, body: text.slice(0, 2000), offline_id: `p-${Date.now().toString(36)}` });
      setMessage(result.sent ? 'Kept in your notes for the day.' : 'Kept on this phone; it will be sent when you are online.');
      onSaved();
    } catch (error) { setMessage((error as Error).message); }
  };
  return (
    <Card className="p-5">
      <p className={cn(s.serif, 'flex items-center gap-2 text-[22px] font-bold')}><FileSignature size={22} className="text-[#1B5E20]" /> Paperwork</p>
      <p className="mt-1 text-[15px] text-[#3D4A42]">Forms for your job. Fill one in, then share it, print it or keep it in your notes.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {papers.map((paper) => (
          <button key={paper.id} type="button" onClick={() => { setOpen(paper); setValues({}); setMessage(''); }} className="rounded-[14px] border border-[#13201A]/10 bg-white p-3 text-left hover:border-[#2E7D32]">
            <span className="block font-extrabold">{paper.title}</span>
            <span className="text-[13px] text-[#3D4A42]">{paper.why}</span>
          </button>
        ))}
      </div>
      <Sheet open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title ?? ''} wide>
        {open && (
          <div className="space-y-3">
            <p className="text-[14px] text-[#3D4A42]">{open.why}</p>
            {open.fields.map((field) => (
              <Field key={field.key} label={field.label}>
                {field.long
                  ? <textarea rows={3} className={cn(inputClass(), 'min-h-[90px] py-3')} value={values[field.key] ?? ''} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} />
                  : <input type={field.type ?? 'text'} inputMode={field.type === 'number' ? 'numeric' : undefined} className={inputClass()} value={values[field.key] ?? ''} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} />}
              </Field>
            ))}
            <pre className="max-h-[280px] overflow-auto whitespace-pre-wrap rounded-[14px] bg-[#FBFAF4] p-4 text-[14px]">{text}</pre>
            <ShareBar text={text} title={`${open.title} - ${me.name}`} fileName={`${open.id}-${day}`} onNote={setMessage} />
            <Btn tone="ghost" onClick={() => void keep()}>Keep in my notes</Btn>
            {message && <Notice tone="sun">{message}</Notice>}
          </div>
        )}
      </Sheet>
    </Card>
  );
}

export function MyWork({ me, hub, profile }: { me: Me; hub: Hub; profile: JobProfile }) {
  const [day, setDay] = useState(me.today);
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState<WorkNote[]>([]);
  const [kind, setKind] = useState<NoteKind>('done');
  const [area, setArea] = useState<string>(profile.areas[0] ?? '');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [periodKind, setPeriodKind] = useState<PeriodKind>('day');
  const [range, setRange] = useState({ from: me.today, to: me.today });
  const [report, setReport] = useState<{ text: string; period: Period } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [team, setTeam] = useState(false);
  const manager = me.perms.includes('eoffice.manage');

  useEffect(() => { setPending(readPending()); }, [refresh]);
  const saved = useCached<{ notes: WorkNote[] }>(`/eoffice/notes?day=${day}`, refresh);
  const teamNotes = useCached<{ notes: WorkNote[] }>(team && manager ? `/eoffice/notes?scope=team&hub_id=${hub.id}&day=${day}` : null, refresh);

  // Offline notes stay on this phone until the server has them.
  const notes = useMemo(() => {
    const server = saved.data?.notes ?? [];
    const known = new Set(server.map((note) => note.offline_id).filter(Boolean));
    return [...server, ...pending.filter((note) => note.day === day && !known.has(note.offline_id))];
  }, [saved.data, pending, day]);
  useEffect(() => {
    const server = new Set((saved.data?.notes ?? []).map((note) => note.offline_id));
    writePending(readPending().filter((note) => !(note.day === day && server.has(note.offline_id))));
  }, [saved.data, day]);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (body.trim().length < 2) return;
    setBusy(true);
    setMessage('');
    const note: WorkNote = { offline_id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, day, kind, area: area || null, body: body.trim(), created_at: new Date().toISOString() };
    try {
      const result = await send('Work note', '/eoffice/notes', 'POST', { hub_id: hub.id, day, kind, area: note.area, body: note.body, offline_id: note.offline_id });
      if (!result.sent) {
        writePending([...readPending(), { ...note, pending: true }]);
        setMessage('Saved on this phone. It will be sent when you are back online.');
      }
      setBody('');
      setRefresh((value) => value + 1);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (note: WorkNote) => {
    if (note.pending || !note.id) {
      writePending(readPending().filter((item) => item.offline_id !== note.offline_id));
      setRefresh((value) => value + 1);
      return;
    }
    try { await send('Remove work note', `/eoffice/notes/${note.id}`, 'DELETE', {}); setRefresh((value) => value + 1); } catch (error) { setMessage((error as Error).message); }
  };

  const currentPeriod = (): Period => periodKind === 'range'
    ? { kind: 'range', from: range.from <= range.to ? range.from : range.to, to: range.from <= range.to ? range.to : range.from }
    : periodFor(periodKind, day, me.today);

  const prepare = async () => {
    const period = currentPeriod();
    setPreparing(true);
    type Book = Daybook & { by_day?: { day: string; metrics: Partial<Record<MetricKey, number>> }[] };
    let book: Book | null = null;
    let offline = false;
    try {
      const path = period.from === period.to ? `/eoffice/daybook?hub_id=${hub.id}&day=${period.from}` : `/eoffice/daybook?hub_id=${hub.id}&from=${period.from}&to=${period.to}`;
      const result = await cachedGet<Book>(path);
      book = result.data;
      offline = result.stale;
    } catch (error) {
      offline = true;
      if (!/connection/i.test((error as Error).message)) setMessage((error as Error).message);
    }
    const serverNotes = book?.notes ?? [];
    const knownOffline = new Set(serverNotes.map((note) => note.offline_id).filter(Boolean));
    const knownIds = new Set(serverNotes.map((note) => note.id).filter(Boolean));
    const local = [...(saved.data?.notes ?? []), ...readPending()]
      .filter((note) => note.day >= period.from && note.day <= period.to && !knownOffline.has(note.offline_id) && !(note.id && knownIds.has(note.id)));
    const single = period.from === period.to;
    const ticks = single ? readJson<string[]>(checksKey(period.from), []).length : 0;
    const total = single ? (['start', 'during', 'end'] as Moment[]).reduce((sum, moment) => sum + checklist(profile, moment).length, 0) : 0;
    const text = reportText({
      day: period.from, name: me.name, title: me.job_title ?? me.role, department: me.department ?? null, mall: hub.name, profile,
      metrics: book?.metrics ?? null, byDay: book?.by_day ?? [], period,
      actions: (book?.actions ?? []).map((entry) => ({ time: time(entry.at), text: sentence(entry) })),
      notes: [...serverNotes, ...local], offline, checklist: total ? { done: ticks, total } : null,
    });
    setReport({ text, period });
    if (period.kind === 'day' && period.from === me.today) writeJson(REPORT_DONE_KEY, me.today);
    setPreparing(false);
  };

  const teamByPerson = useMemo(() => {
    const groups = new Map<string, WorkNote[]>();
    for (const note of teamNotes.data?.notes ?? []) groups.set(note.author_name ?? 'Team member', [...(groups.get(note.author_name ?? 'Team member') ?? []), note]);
    return [...groups.entries()];
  }, [teamNotes.data]);
  const slug = me.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  return (
    <div className="space-y-5">
      <Title kicker={longDay(day)} aside={<input type="date" aria-label="Day" className={cn(inputClass(), 'w-auto')} value={day} max={me.today} onChange={(event) => { setDay(event.target.value || me.today); setReport(null); }} />}>My work</Title>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <RoleCard me={me} profile={profile} />
        <Guide profile={profile} day={day} isToday={day === me.today} />
      </div>

      <Card className="p-5">
        <p className={cn(s.serif, 'text-[22px] font-bold')}>Write a note</p>
        <form onSubmit={add} className="mt-2 space-y-3">
          <Seg label="Kind of note" value={kind} onChange={setKind} options={NOTE_KINDS.map((item) => ({ value: item.value, label: item.label }))} />
          {profile.areas.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Part of your job">
              {profile.areas.map((item) => (
                <button key={item} type="button" onClick={() => setArea(area === item ? '' : item)} aria-pressed={area === item}
                  className={cn('min-h-[36px] rounded-full border px-3 text-[13px] font-extrabold', area === item ? 'border-[#1B5E20] bg-[#1B5E20] text-[#FFD54F]' : 'border-[#13201A]/15 bg-white')}>
                  {AREAS[item].label}
                </button>
              ))}
            </div>
          )}
          <Field label={`Note for ${day === me.today ? 'today' : longDay(day)}`} hint={`${profile.prompts.slice(0, 2).join(' · ')}. To write about an earlier day, change the date at the top.`}>
            <textarea rows={3} maxLength={2000} className={cn(inputClass(), 'min-h-[96px] py-3')} value={body} onChange={(event) => setBody(event.target.value)} placeholder="What did you do, what is left, what needs attention?" />
          </Field>
          <Btn type="submit" busy={busy} disabled={body.trim().length < 2}>Save note</Btn>
          {message && <Notice tone="sun">{message}</Notice>}
        </form>

        {notes.length ? (
          <ul className="mt-4 space-y-2">
            <AnimatePresence initial={false}>
              {notes.map((note) => (
                <motion.li key={note.id ?? note.offline_id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -20 }} className="flex items-start gap-3 rounded-[14px] border border-[#13201A]/10 bg-white p-3">
                  <Chip tone={note.kind === 'issue' ? 'red' : note.kind === 'done' ? 'green' : note.kind === 'plan' ? 'sun' : 'plain'}>{NOTE_KINDS.find((item) => item.value === note.kind)?.label}</Chip>
                  <div className="min-w-0 flex-1">
                    <p className="whitespace-pre-wrap text-[15px]">{note.body}</p>
                    <p className="mt-1 text-[12px] text-[#3D4A42]">{time(note.created_at)}{note.area && AREAS[note.area as keyof typeof AREAS] ? ` · ${AREAS[note.area as keyof typeof AREAS].label}` : ''}{note.pending ? ' · waiting to send' : ''}</p>
                  </div>
                  <button type="button" aria-label="Remove note" onClick={() => void remove(note)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#C62828] hover:bg-[#FDECEC]"><Trash2 size={17} /></button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        ) : saved.loading ? <p className="mt-3 text-[#3D4A42]">Loading…</p> : <div className="mt-3"><Empty title="No notes for this day yet">Add what you did as you go. Your reports are built from these notes and from what you recorded in the office.</Empty></div>}
      </Card>

      <Card className="p-5">
        <p className={cn(s.serif, 'flex items-center gap-2 text-[22px] font-bold')}><FileText size={22} className="text-[#1B5E20]" /> Reports</p>
        <div className="mt-3 space-y-3">
          <Seg label="Report period" value={periodKind} onChange={(value) => { setPeriodKind(value); setReport(null); }} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'range', label: 'Choose dates' }]} />
          {periodKind === 'range' ? (
            <div className="flex flex-wrap gap-3">
              <Field label="From"><input type="date" className={inputClass()} value={range.from} max={me.today} onChange={(event) => setRange({ ...range, from: event.target.value || me.today })} /></Field>
              <Field label="To"><input type="date" className={inputClass()} value={range.to} max={me.today} onChange={(event) => setRange({ ...range, to: event.target.value || me.today })} /></Field>
            </div>
          ) : <p className="text-[15px] text-[#3D4A42]">{periodTitle(currentPeriod()).split(' · ')[1]}</p>}
          <Btn onClick={() => void prepare()} busy={preparing}><FileText size={18} /> {report ? 'Prepare again' : 'Prepare report'}</Btn>
        </div>
        {report ? (
          <>
            <pre className="mt-3 max-h-[480px] overflow-auto whitespace-pre-wrap rounded-[14px] bg-[#FBFAF4] p-4 text-[14px] leading-relaxed">{report.text}</pre>
            <ShareBar text={report.text} title={`${periodTitle(report.period)} - ${me.name}`} fileName={`${report.period.kind}-report-${slug}-${report.period.from}`} onNote={setMessage} />
          </>
        ) : <p className="mt-2 text-[15px] text-[#3D4A42]">Prepare it, read it through, then share it with your supervisor or your team group.</p>}
      </Card>

      <Paperwork me={me} hub={hub} profile={profile} day={day} onSaved={() => setRefresh((value) => value + 1)} />

      {manager && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={cn(s.serif, 'text-[22px] font-bold')}>Team notes at {hub.name}</p>
            <Btn tone="ghost" onClick={() => setTeam(!team)}><Users size={18} /> {team ? 'Hide' : 'Show'}</Btn>
          </div>
          {team && (teamByPerson.length ? (
            <div className="mt-3 space-y-4">
              {teamByPerson.map(([person, items]) => (
                <div key={person}>
                  <p className="font-extrabold">{person}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-[15px]">{items.map((note) => <li key={note.id}><span className="font-bold">{NOTE_KINDS.find((item) => item.value === note.kind)?.label}:</span> {note.body}</li>)}</ul>
                </div>
              ))}
            </div>
          ) : <p className="mt-2 text-[#3D4A42]">{teamNotes.loading ? 'Loading…' : 'No one at this mall has written notes for this day yet.'}</p>)}
        </Card>
      )}
    </div>
  );
}
