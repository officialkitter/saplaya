'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Copy, Download, FileText, Mail, MessageCircle, Printer, Share2, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { cn } from '@/lib/format';
import { cachedGet, send, useCached, type Hub, type Me } from './api';
import { sentence } from './audit-story';
import s from './eoffice.module.css';
import { AREAS, NOTE_KINDS, longDay, reportText, type Daybook, type JobProfile, type NoteKind, type WorkNote } from './job';
import { time } from './Overview';
import { Btn, Card, Chip, Empty, Field, Notice, Seg, Title, inputClass } from './ui';

const PENDING_KEY = 'saplaya.eoffice.pending-notes';

/** Inside the eOffice Android app: version 1.3+ shares through the phone; files and printing are not available there. */
function appShell() {
  if (typeof navigator === 'undefined') return { inApp: false, nativeShare: false };
  const match = navigator.userAgent.match(/SaplayaEOfficeApp\/(\d+)\.(\d+)/);
  const bridge = typeof window !== 'undefined' && Boolean((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView);
  if (!match) return { inApp: false, nativeShare: false };
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return { inApp: true, nativeShare: bridge && (major > 1 || (major === 1 && minor >= 3)) };
}

function readPending(): WorkNote[] {
  try { return JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? '[]') as WorkNote[]; } catch { return []; }
}
function writePending(notes: WorkNote[]) {
  try { window.localStorage.setItem(PENDING_KEY, JSON.stringify(notes.slice(-200))); } catch { /* private mode */ }
}

/** "Your role" card: what the office understood from the job title and description. */
export function RoleCard({ me, profile, compact = false }: { me: Me; profile: JobProfile; compact?: boolean }) {
  return (
    <Card className="p-5">
      <p className="text-[12px] font-extrabold uppercase tracking-[0.18em] text-[#1B5E20]">Your role</p>
      <p className={cn(s.serif, 'mt-1 text-[24px] font-bold leading-tight')}>{me.job_title || me.role}</p>
      {me.department && <p className="text-[14px] text-[#3D4A42]">{me.department}</p>}
      {profile.areas.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">{profile.areas.map((area) => <Chip key={area} tone="green">{AREAS[area].label}</Chip>)}</div>
      )}
      {!compact && profile.duties.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-[15px] text-[#13201A]">{profile.duties.map((duty) => <li key={duty}>{duty}</li>)}</ul>
      )}
      {!me.job_description && (
        <p className="mt-3 text-[13px] text-[#3D4A42]">Your office is arranged from your title and permissions. An administrator can add your job description in Admin, Team management, so it fits your work more closely.</p>
      )}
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
  const [report, setReport] = useState<string | null>(null);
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
    const left = readPending().filter((note) => !(note.day === day && server.has(note.offline_id)));
    writePending(left);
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
    try {
      await send('Remove work note', `/eoffice/notes/${note.id}`, 'DELETE', {});
      setRefresh((value) => value + 1);
    } catch (error) { setMessage((error as Error).message); }
  };

  const prepare = async () => {
    setPreparing(true);
    let book: Daybook | null = null;
    let offline = false;
    try {
      const result = await cachedGet<Daybook>(`/eoffice/daybook?hub_id=${hub.id}&day=${day}`);
      book = result.data;
      offline = result.stale;
    } catch { offline = true; }
    const serverNotes = book?.notes ?? [];
    const known = new Set(serverNotes.map((note) => note.offline_id).filter(Boolean));
    const allNotes = [...serverNotes, ...notes.filter((note) => !note.id && !known.has(note.offline_id))];
    setReport(reportText({
      day, name: me.name, title: me.job_title ?? me.role, department: me.department ?? null, mall: hub.name, profile,
      metrics: book?.metrics ?? null,
      actions: (book?.actions ?? []).map((entry) => ({ time: time(entry.at), text: sentence(entry) })),
      notes: allNotes, offline,
    }));
    setPreparing(false);
  };

  const fileName = `daily-report-${me.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${day}`;
  const download = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${fileName}.txt` });
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const shell = useMemo(appShell, []);
  const share = async () => {
    if (!report) return;
    if (shell.nativeShare) {
      (window as unknown as { ReactNativeWebView: { postMessage: (data: string) => void } }).ReactNativeWebView.postMessage(JSON.stringify({ type: 'share', title: `Daily report ${day}`, text: report }));
      return;
    }
    try {
      const file = new File([report], `${fileName}.txt`, { type: 'text/plain' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ title: `Daily report ${day}`, text: report, files: [file] });
      else if (navigator.share) await navigator.share({ title: `Daily report ${day}`, text: report });
      else { await navigator.clipboard.writeText(report); setMessage('Copied. Paste it into your group chat or email.'); }
    } catch { /* the person closed the share sheet */ }
  };
  const copy = async () => {
    if (!report) return;
    try { await navigator.clipboard.writeText(report); setMessage('Report copied.'); } catch { setMessage('Copy is blocked on this device. Use Download instead.'); }
  };
  const print = () => {
    if (!report) return;
    const page = window.open('', '_blank');
    if (!page) { setMessage('Allow pop-ups to print or save as PDF.'); return; }
    const escaped = report.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
    page.document.write(`<!doctype html><title>${fileName}</title><style>body{font:15px/1.55 Georgia,serif;margin:40px;color:#13201A}pre{white-space:pre-wrap;font:inherit}h1{font-size:13px;letter-spacing:.2em;color:#1B5E20}</style><h1>SAPLAYA</h1><pre>${escaped}</pre>`);
    page.document.close();
    page.focus();
    page.print();
  };

  const teamByPerson = useMemo(() => {
    const groups = new Map<string, WorkNote[]>();
    for (const note of teamNotes.data?.notes ?? []) groups.set(note.author_name ?? 'Team member', [...(groups.get(note.author_name ?? 'Team member') ?? []), note]);
    return [...groups.entries()];
  }, [teamNotes.data]);

  return (
    <div className="space-y-5">
      <Title kicker={longDay(day)} aside={<input type="date" aria-label="Day" className={cn(inputClass(), 'w-auto')} value={day} max={me.today} onChange={(event) => { setDay(event.target.value || me.today); setReport(null); }} />}>My work</Title>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <RoleCard me={me} profile={profile} />

        <Card className="p-5">
          <form onSubmit={add} className="space-y-3">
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
            <Field label="Note" hint={profile.prompts.slice(0, 2).join(' · ')}>
              <textarea rows={3} maxLength={2000} className={cn(inputClass(), 'min-h-[96px] py-3')} value={body} onChange={(event) => setBody(event.target.value)} placeholder="What did you do, what is left, what needs attention?" />
            </Field>
            <Btn type="submit" busy={busy} disabled={body.trim().length < 2}>Save note</Btn>
            {message && <Notice tone="sun">{message}</Notice>}
          </form>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={cn(s.serif, 'text-[22px] font-bold')}>Notes for the day</p>
          {saved.stale && <Chip tone="sun">Saved copy</Chip>}
        </div>
        {notes.length ? (
          <ul className="mt-3 space-y-2">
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
        ) : saved.loading ? <p className="mt-3 text-[#3D4A42]">Loading…</p> : <Empty title="No notes yet">Add what you did as you go. Your daily report is built from these notes and from what you recorded in the office.</Empty>}
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={cn(s.serif, 'text-[22px] font-bold')}>Daily report</p>
          <Btn tone="ghost" onClick={() => void prepare()} busy={preparing}><FileText size={18} /> {report ? 'Prepare again' : 'Prepare report'}</Btn>
        </div>
        {report ? (
          <>
            <pre className="mt-3 max-h-[480px] overflow-auto whitespace-pre-wrap rounded-[14px] bg-[#FBFAF4] p-4 text-[14px] leading-relaxed">{report}</pre>
            <div className="mt-3 flex flex-wrap gap-2">
              {(!shell.inApp || shell.nativeShare) && <Btn onClick={() => void share()}><Share2 size={18} /> Share</Btn>}
              <a className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#25D366] px-5 font-extrabold text-white" href={`https://wa.me/?text=${encodeURIComponent(report.slice(0, 6000))}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> WhatsApp</a>
              <Btn tone="ghost" onClick={() => void copy()}><Copy size={18} /> Copy</Btn>
              <a className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[#13201A]/15 bg-white px-5 font-extrabold" href={`mailto:?subject=${encodeURIComponent(`Daily report ${day} - ${me.name}`)}&body=${encodeURIComponent(report.slice(0, 6000))}`}><Mail size={18} /> Email</a>
              {!shell.inApp && <Btn tone="ghost" onClick={download}><Download size={18} /> Download</Btn>}
              {!shell.inApp && <Btn tone="ghost" onClick={print}><Printer size={18} /> Print or PDF</Btn>}
            </div>
          </>
        ) : <p className="mt-2 text-[15px] text-[#3D4A42]">Prepare the report at the end of the day, check it, then share it with your supervisor or your team group.</p>}
      </Card>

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
