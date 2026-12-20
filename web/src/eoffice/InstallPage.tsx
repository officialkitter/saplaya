'use client';

import { motion } from 'framer-motion';
import { Check, Download, PlusSquare, Share, ShieldCheck, Smartphone } from 'lucide-react';
import { EOFFICE_ANDROID_LINK } from './downloads';
import Image from 'next/image';
import { useState } from 'react';
import { cn } from '@/lib/format';
import s from './eoffice.module.css';
import { useInstall, type Platform } from './install';

const LINK = 'https://www.saplaya.org/e-office/install';

const STEPS: Record<Platform, { title: string; steps: { icon: typeof Share; text: string }[] }> = {
  ios: {
    title: 'iPhone and iPad',
    steps: [
      { icon: Smartphone, text: 'Open this page in Safari.' },
      { icon: Share, text: 'Tap the Share button at the bottom of the screen.' },
      { icon: PlusSquare, text: 'Choose “Add to Home Screen”, then tap Add.' },
    ],
  },
  android: {
    title: 'Android',
    steps: [
      { icon: Download, text: 'Tap “Download for Android” and open the file.' },
      { icon: ShieldCheck, text: 'If the phone asks, allow installing from this source, then Install.' },
      { icon: Smartphone, text: 'Open Saplaya e-Office from your apps and sign in.' },
    ],
  },
  desktop: {
    title: 'Computer',
    steps: [
      { icon: Smartphone, text: 'Open this page in Chrome or Edge.' },
      { icon: Download, text: 'Click the install icon at the right of the address bar.' },
      { icon: Check, text: 'The e-Office opens in its own window from now on.' },
    ],
  },
};

/** Public download page for the e-Office app: one link for Android, iPhone and computers. */
export function InstallPage() {
  const { canPrompt, install, installed, platform, inAppBrowser } = useInstall();
  const [tab, setTab] = useState<Platform | null>(null);
  const [copied, setCopied] = useState(false);
  const shown = tab ?? platform;

  return (
    <main className={cn(s.root, 'px-5 pb-16 pt-10')}>
      <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
        <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <div className="flex items-center gap-3">
            <Image src="/saplaya-round.png" alt="" width={56} height={56} className="rounded-full" priority />
            <div>
              <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-[#1B5E20]">Saplaya</p>
              <p className={cn(s.serif, 'text-[26px] font-bold leading-none')}>e-Office</p>
            </div>
          </div>
          <h1 className={cn(s.serif, 'mt-8 text-[44px] font-bold leading-[1.02] sm:text-[56px]')}>The office in your pocket</h1>
          <p className="mt-4 max-w-lg text-[18px] leading-relaxed text-[#3D4A42]">
            Take orders, run the market, pack, deliver and keep the books from your phone. It opens instantly, works with a weak signal, and keeps your place when you are offline.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {installed ? (
              <a href="/e-office" className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-[#2E7D32] px-7 text-[17px] font-extrabold text-white"><Check size={20} /> Installed. Open the e-Office</a>
            ) : platform === 'android' ? (
              <a href={EOFFICE_ANDROID_LINK} className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-[#2E7D32] px-7 text-[17px] font-extrabold text-white shadow-[0_14px_30px_-14px_rgba(46,125,50,0.9)]"><Download size={20} /> Download for Android</a>
            ) : canPrompt ? (
              <button type="button" onClick={() => void install()} className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-[#2E7D32] px-7 text-[17px] font-extrabold text-white shadow-[0_14px_30px_-14px_rgba(46,125,50,0.9)]"><Download size={20} /> Install the app</button>
            ) : (
              <a href="#how" className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-[#2E7D32] px-7 text-[17px] font-extrabold text-white"><Download size={20} /> How to install</a>
            )}
            <a href="/e-office" className="inline-flex min-h-[56px] items-center justify-center rounded-[16px] border-[1.5px] border-[#13201A]/20 bg-white px-7 text-[17px] font-bold">Open in the browser</a>
          </div>
          {inAppBrowser && !installed && (
            <p className="mt-4 rounded-[14px] border border-[#FFB300] bg-[#FFF6D6] px-4 py-3 text-[15px] font-semibold">
              You opened this inside another app. Open it in {platform === 'ios' ? 'Safari' : 'Chrome'} to install.
            </p>
          )}
          <p className="mt-5 text-[14px] text-[#3D4A42]">For Saplaya staff. You sign in with the account the administrator gave you; access follows your role and work areas.</p>
        </motion.section>

        <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }} id="how" className={cn(s.card, 'p-6')}>
          <div role="tablist" aria-label="Device" className="grid grid-cols-3 gap-1 rounded-[14px] bg-[#13201A]/[0.05] p-1">
            {(['android', 'ios', 'desktop'] as const).map((key) => (
              <button key={key} type="button" role="tab" aria-selected={shown === key} onClick={() => setTab(key)} className={cn('min-h-[44px] rounded-[11px] text-[15px] font-bold transition', shown === key ? 'bg-white shadow-sm' : 'text-[#3D4A42]')}>
                {key === 'android' ? 'Android' : key === 'ios' ? 'iPhone' : 'Computer'}
              </button>
            ))}
          </div>
          <h2 className={cn(s.serif, 'mt-5 text-[26px] font-bold')}>Install on {STEPS[shown].title}</h2>
          <ol className="mt-3 space-y-3">
            {STEPS[shown].steps.map(({ icon: Icon, text }, index) => (
              <li key={text} className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#E8F5E9] text-[#1B5E20]"><Icon size={19} /></span>
                <span className="pt-2 text-[16px]"><b className="mr-1">{index + 1}.</b>{text}</span>
              </li>
            ))}
          </ol>
          {shown === 'android' && (
            <a href={EOFFICE_ANDROID_LINK} className="mt-5 flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-[#13201A] px-6 text-[17px] font-extrabold text-white"><Download size={20} /> Download for Android</a>
          )}
          <div className="mt-6 flex items-center gap-4 border-t border-[#13201A]/10 pt-5">
            <Image src="/e-office/install-qr.svg" alt="QR code for the e-Office download page" width={112} height={112} className="rounded-[10px] border border-[#13201A]/10 bg-white p-1" unoptimized />
            <div className="min-w-0">
              <p className="font-bold">On a computer now?</p>
              <p className="text-[14px] text-[#3D4A42]">Scan this with the phone camera to open the download page there.</p>
              <button type="button" onClick={() => { void navigator.clipboard?.writeText(LINK).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} className="mt-2 text-[14px] font-bold text-[#1B5E20] underline underline-offset-4">{copied ? 'Link copied' : 'Copy the link'}</button>
            </div>
          </div>
        </motion.section>
      </div>
    </main>
  );
}
