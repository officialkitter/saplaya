'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Camera, MapPin, MessageSquareText, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { CountryCodePicker } from '@/components/CountryCodePicker';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { useCustomerSession } from '@/lib/customer-session';
import { authErrorMessage, toE164 } from '@/lib/display';
import { useGlobalMarket } from '@/lib/global-market';

type Step = 'choose' | 'phone' | 'code' | 'register';

/** Phone (SMS code) sign-in is switched off for now; Google and guest checkout remain. Set to true to bring it back. */
const PHONE_SIGN_IN_ENABLED = false;

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function AuthModal() {
  const session = useCustomerSession();
  const market = useGlobalMarket();
  const { authOpen, authReason, closeAuth, status, available } = session;
  const [step, setStep] = useState<Step>('choose');
  const [dial, setDial] = useState('+255');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [useArea, setUseArea] = useState(true);

  // Move to registration whenever the account still needs details; close once done.
  useEffect(() => {
    if (status === 'needs_registration') {
      setStep('register');
      setName(session.profile?.full_name ?? '');
      setRegPhone(session.profile?.phone ?? '');
      setAvatarUrl(session.profile?.avatar_url ?? null);
    } else if (status === 'signed_in' && authOpen && step !== 'register') {
      closeAuth();
    }
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!authOpen) {
      setError('');
      setCode('');
      if (status !== 'needs_registration') setStep('choose');
    }
  }, [authOpen, status]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await session.sendSmsCode(toE164(dial, phone));
      setStep('code');
    });
  };

  const verify = (event: FormEvent) => {
    event.preventDefault();
    void run(() => session.verifySmsCode(code.trim()));
  };

  const register = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const area = useArea && market.location && market.placeName
        ? { label: 'Home', address: market.placeName, lat: market.location.lat, lng: market.location.lng }
        : null;
      const e164 = toE164(dial, regPhone);
      await session.saveRegistration({ full_name: name.trim(), phone: e164, avatar_url: avatarUrl, default_address: area });
      closeAuth();
    });
  };

  const title = step === 'register' ? 'Finish creating your account' : 'Register / Log in';
  const slide = { initial: { opacity: 0, x: 24 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -24 } };

  return (
    <Modal open={authOpen} onClose={closeAuth} title={title}>
      {authReason && step === 'choose' && <p className="mb-4 rounded-2xl bg-sun-soft px-4 py-3 text-sm font-semibold text-ink">{authReason}</p>}
      {error && <p role="alert" className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
      <AnimatePresence mode="wait" initial={false}>
        {step === 'choose' && (
          <motion.div key="choose" {...slide} className="space-y-3">
            {available ? (
              <>
                <p className="text-ink-soft">One account for the Saplaya website and app: your orders, lists and saved addresses in one place.</p>
                <Button variant="soft" className="w-full border border-line bg-white text-ink" disabled={busy} onClick={() => run(session.signInWithGoogle)} icon={<GoogleMark />}>
                  Continue with Google
                </Button>
                {PHONE_SIGN_IN_ENABLED && (
                  <Button variant="soft" className="w-full" disabled={busy} onClick={() => { setStep('phone'); }} icon={<MessageSquareText size={19} aria-hidden />}>
                    Continue with phone number
                  </Button>
                )}
              </>
            ) : (
              <p className="text-ink-soft">Customer accounts are being switched on. You can keep shopping and ordering as a guest.</p>
            )}
            <div className="flex items-center gap-3 py-1 text-xs font-bold uppercase text-ink-mute"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
            <button type="button" onClick={closeAuth} className="min-h-11 w-full rounded-2xl border border-line font-bold text-ink hover:bg-leaf-soft">
              Continue as guest
            </button>
            <p className="text-center text-xs text-ink-mute">Guests can browse and order as usual. If you register later, your guest orders move to your account.</p>
          </motion.div>
        )}

        {step === 'phone' && (
          <motion.form key="phone" {...slide} onSubmit={sendCode} className="space-y-4">
            <button type="button" onClick={() => setStep('choose')} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-leaf-deep"><ArrowLeft size={16} aria-hidden /> Other options</button>
            <div className="flex gap-2">
              <div className="w-32 shrink-0"><CountryCodePicker value={dial} onChange={setDial} /></div>
              <label className="block flex-1">
                <span className="sr-only">Phone number</span>
                <Input type="tel" inputMode="tel" autoComplete="tel-national" required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="712 345 678" />
              </label>
            </div>
            <p className="text-sm text-ink-mute">We’ll text you a 6-digit code. Standard SMS rates may apply.</p>
            <Button type="submit" className="w-full" disabled={busy || phone.replace(/\D/g, '').length < 6}>Send code</Button>
          </motion.form>
        )}

        {step === 'code' && (
          <motion.form key="code" {...slide} onSubmit={verify} className="space-y-4">
            <button type="button" onClick={() => setStep('phone')} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-leaf-deep"><ArrowLeft size={16} aria-hidden /> Change number</button>
            <Field label={`Code sent to ${toE164(dial, phone)}`}>
              <Input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} className="text-center text-2xl tracking-[0.5em]" />
            </Field>
            <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>Verify and continue</Button>
          </motion.form>
        )}

        {step === 'register' && (
          <motion.form key="register" {...slide} onSubmit={register} className="space-y-4">
            <p className="text-ink-soft">Welcome to Saplaya! A few details so farms know who to deliver to.</p>
            <div className="flex items-center gap-4">
              <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-leaf-soft text-leaf-deep">
                {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded avatar preview */}
                {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : <UserRound size={28} aria-hidden />}
              </span>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border border-line px-3 text-sm font-bold text-ink hover:bg-leaf-soft">
                <Camera size={17} aria-hidden /> {avatarUrl ? 'Change photo' : 'Add a photo (optional)'}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void run(async () => setAvatarUrl(await session.uploadAvatar(file)));
                }} />
              </label>
            </div>
            <Field label="Full name"><Input required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field>
            <Field label="Phone number" hint="Used by drivers on delivery day.">
              <div className="flex gap-2">
                {!regPhone.startsWith('+') && <div className="w-32 shrink-0"><CountryCodePicker value={dial} onChange={setDial} /></div>}
                <Input type="tel" required autoComplete="tel" value={regPhone} onChange={(event) => setRegPhone(event.target.value)} />
              </div>
            </Field>
            <label className="flex items-start gap-3 rounded-2xl border border-line p-3">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-leaf" checked={useArea && Boolean(market.location)} disabled={!market.location} onChange={(event) => setUseArea(event.target.checked)} />
              <span className="text-sm">
                <span className="flex items-center gap-1 font-bold text-ink"><MapPin size={15} aria-hidden /> Default delivery area</span>
                <span className="text-ink-soft">{market.location && market.placeName ? market.placeName : 'Set your location with the pin in the top bar, or add it later in My account.'}</span>
              </span>
            </label>
            <Button type="submit" className="w-full" disabled={busy || name.trim().length < 2 || regPhone.replace(/\D/g, '').length < 6}>Create my account</Button>
          </motion.form>
        )}
      </AnimatePresence>
    </Modal>
  );
}
