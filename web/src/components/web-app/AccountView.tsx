'use client';

import Link from 'next/link';
import { AudioLines, Bell, Camera, ChevronRight, Crown, ListChecks, LogOut, MapPin, Package, Settings, Shield, UserRound } from 'lucide-react';
import { IntelligenceMark } from '@/components/assistant/IntelligenceMark';
import { openAssistantSettings } from '@/components/assistant/settings';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { initialsFor, useCustomerSession } from '@/lib/customer-session';
import { useMarketPath } from '@/lib/market-base';

function Row({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center gap-3 px-5 py-3 font-bold text-ink hover:bg-leaf-soft">
        <span className="text-leaf-deep">{icon}</span>
        <span className="flex-1">{children}</span>
        <ChevronRight size={18} aria-hidden className="text-ink-mute" />
      </Link>
    </li>
  );
}

export function AccountView() {
  const session = useCustomerSession();
  const { status, profile, defaultAddress, openAuth } = session;
  const marketPath = useMarketPath();
  const [name, setName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setName(profile?.full_name ?? '');
    setAvatarUrl(profile?.avatar_url ?? null);
  }, [profile?.full_name, profile?.avatar_url]);

  if (status === 'loading') return <div className="mx-auto max-w-3xl px-4 py-10"><div className="h-60 animate-pulse rounded-3xl bg-line" /></div>;

  if (status === 'guest') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-leaf-soft text-leaf-deep"><UserRound size={28} aria-hidden /></span>
        <h1 className="mt-4 font-display text-3xl font-extrabold">Your account</h1>
        <p className="mx-auto mt-2 max-w-md text-ink-soft">You’re shopping as a guest.</p>
        <button type="button" onClick={() => openAuth()} className="mt-5 min-h-11 rounded-2xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">Register / Log in</button>
      </div>
    );
  }

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile?.phone) {
      openAuth('Finish registering to save your details.');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await session.saveRegistration({ full_name: name.trim(), phone: profile.phone, avatar_url: avatarUrl, default_address: defaultAddress });
      setMessage({ kind: 'ok', text: 'Saved.' });
    } catch (cause) {
      setMessage({ kind: 'error', text: cause instanceof Error ? cause.message : 'Could not save your details.' });
    } finally {
      setBusy(false);
    }
  };

  const changePhoto = async (file: File) => {
    setBusy(true);
    setMessage(null);
    try {
      setAvatarUrl(await session.uploadAvatar(file));
      setMessage({ kind: 'ok', text: 'Photo uploaded. Press Save to keep it.' });
    } catch (cause) {
      setMessage({ kind: 'error', text: cause instanceof Error ? cause.message : 'Could not upload your photo.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">My account</h1>

      <form onSubmit={(event) => void save(event)} className="mt-6 rounded-3xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-center gap-4">
          <label className="relative grid h-20 w-20 cursor-pointer place-items-center overflow-hidden rounded-full bg-leaf-soft font-display text-2xl font-extrabold text-leaf-deep focus-within:ring-2 focus-within:ring-leaf">
            {avatarUrl
              // eslint-disable-next-line @next/next/no-img-element -- avatars come from Supabase storage or Google and are tiny.
              ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
              : initialsFor({ full_name: name || profile?.full_name, phone: profile?.phone, email: profile?.email })}
            <span className="absolute inset-x-0 bottom-0 grid h-7 place-items-center bg-ink/60 text-white"><Camera size={14} aria-hidden /></span>
            <span className="sr-only">Change photo</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void changePhoto(file);
            }} />
          </label>
          <div className="min-w-0 flex-1">
            <label htmlFor="account-name" className="text-sm font-bold text-ink">Name</label>
            <input id="account-name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} autoComplete="name" className="mt-1 min-h-11 w-full rounded-2xl border border-line px-4 focus:border-leaf focus:outline-none focus:ring-2 focus:ring-leaf/30" />
          </div>
        </div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-bold text-ink">Phone</dt>
            <dd className="text-ink-soft">{profile?.phone ?? 'Not added yet'}</dd>
          </div>
          {profile?.email && (
            <div>
              <dt className="font-bold text-ink">Email</dt>
              <dd className="break-all text-ink-soft">{profile.email}</dd>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className="flex items-center gap-1 font-bold text-ink"><MapPin size={14} aria-hidden /> Default delivery area</dt>
            <dd className="text-ink-soft">{defaultAddress ? `${defaultAddress.label} · ${defaultAddress.address}` : 'Not set. Pick a delivery address at checkout to save one.'}</dd>
          </div>
        </dl>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className="min-h-11 rounded-2xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
          {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'text-sm font-semibold text-red-700' : 'text-sm font-semibold text-leaf-deep'}>{message.text}</p>}
        </div>
      </form>

      <section aria-labelledby="saplaya-settings" className="mt-6 overflow-hidden rounded-3xl border border-line bg-white">
        <div className="flex items-center gap-3 bg-[#06180C] px-5 py-4 text-white">
          <IntelligenceMark size={36} />
          <div className="min-w-0 flex-1">
            <h2 id="saplaya-settings" className="font-display text-lg font-extrabold">Saplaya Intelligence</h2>
            <p className="text-sm text-white/70">Your assistant: plan, voice, personal touches and privacy.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
          {([['plan', 'Plan', Crown], ['voice', 'Voice', AudioLines], ['personal', 'Personal', UserRound], ['privacy', 'Privacy', Shield]] as const).map(([section, label, Icon]) => (
            <button key={section} type="button" onClick={() => openAssistantSettings(section)} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-line text-sm font-bold text-ink transition hover:border-leaf/40 hover:bg-leaf-soft">
              <Icon size={19} aria-hidden className="text-leaf-deep" />{label}
            </button>
          ))}
        </div>
      </section>

      <ul className="mt-6 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-white">
        <Row href={marketPath('/orders')} icon={<Package size={19} aria-hidden />}>Orders</Row>
        <Row href={marketPath('/list')} icon={<ListChecks size={19} aria-hidden />}>My lists</Row>
        <Row href={marketPath('/notifications')} icon={<Bell size={19} aria-hidden />}>Notifications</Row>
        <Row href={marketPath('/notifications/settings')} icon={<Settings size={19} aria-hidden />}>Notification settings</Row>
      </ul>

      <button type="button" onClick={() => void session.signOut()} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-2xl border border-line bg-white px-5 font-bold text-ink hover:border-red-300 hover:text-red-700">
        <LogOut size={18} aria-hidden /> Sign out
      </button>
    </div>
  );
}
