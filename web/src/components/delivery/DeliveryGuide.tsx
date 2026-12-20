'use client';

import { motion } from 'framer-motion';
import { Bike, Car, Copy, Landmark, LocateFixed, MapPin, Navigation, Share2, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { bearingDeg, compassWord, directionsUrl, distanceM, distanceText, embedUrl, pinText, placeUrl, type Pin } from '@/lib/geo';

type Fix = { pin: Pin; accuracy: number };
type OrientationEventWithCompass = DeviceOrientationEvent & { webkitCompassHeading?: number };
type OrientationPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * Takes the rider to the customer's map pin. The map and turn-by-turn need data; the arrow and the
 * distance come from the phone's GPS and compass alone, so they keep working with no signal.
 */
export function DeliveryGuide({ destination, name, directions, compact = false }: {
  destination: Pin;
  name: string;
  directions?: string | null;
  compact?: boolean;
}) {
  const [online, setOnline] = useState(true);
  const [guiding, setGuiding] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);
  const watch = useRef<number | null>(null);
  const lock = useRef<{ release: () => Promise<void> } | null>(null);
  const buzzed = useRef(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const onOrientation = useCallback((event: Event) => {
    const e = event as OrientationEventWithCompass;
    if (typeof e.webkitCompassHeading === 'number') setHeading(e.webkitCompassHeading);
    else if (e.absolute && typeof e.alpha === 'number') setHeading((360 - e.alpha) % 360);
  }, []);

  const stop = useCallback(() => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    window.removeEventListener('deviceorientationabsolute', onOrientation);
    window.removeEventListener('deviceorientation', onOrientation);
    void lock.current?.release().catch(() => {});
    lock.current = null;
    setGuiding(false);
  }, [onOrientation]);

  useEffect(() => stop, [stop]);

  const start = async () => {
    setProblem('');
    if (!('geolocation' in navigator)) { setProblem('This device cannot share its location.'); return; }
    // iPhone asks for the compass separately, and only from a tap.
    const Orientation = (window as unknown as { DeviceOrientationEvent?: OrientationPermission }).DeviceOrientationEvent;
    try { if (Orientation?.requestPermission) await Orientation.requestPermission(); } catch { /* the map arrow still works */ }
    window.addEventListener('deviceorientationabsolute', onOrientation);
    window.addEventListener('deviceorientation', onOrientation);
    try {
      const wake = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      lock.current = (await wake?.request('screen')) ?? null;
    } catch { /* screen may dim */ }
    buzzed.current = false;
    watch.current = navigator.geolocation.watchPosition(
      (position) => setFix({ pin: { lat: position.coords.latitude, lng: position.coords.longitude }, accuracy: position.coords.accuracy }),
      (error) => setProblem(error.code === error.PERMISSION_DENIED ? 'Location is off for this site. Allow it in the browser settings.' : 'Looking for GPS…'),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    setGuiding(true);
  };

  const distance = fix ? distanceM(fix.pin, destination) : null;
  const bearing = fix ? bearingDeg(fix.pin, destination) : null;
  const arrived = distance !== null && fix !== null && distance <= Math.max(25, Math.min(fix.accuracy, 60));

  useEffect(() => {
    if (arrived && !buzzed.current) {
      buzzed.current = true;
      try { navigator.vibrate?.([120, 80, 120]); } catch { /* no vibration */ }
    }
  }, [arrived]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(pinText(destination)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };
  const share = async () => {
    const url = placeUrl(destination);
    try {
      if (navigator.share) { await navigator.share({ title: `Delivery for ${name}`, url }); return; }
    } catch { return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(`Delivery for ${name}: ${url}`)}`, '_blank', 'noopener');
  };

  // With a compass the dial turns with the phone, so the arrow points the real way; without one it reads like a map (north up).
  const dial = heading === null ? 0 : -heading;

  return (
    <section className="overflow-hidden rounded-[22px] border border-[#13201A]/10 bg-white shadow-[0_18px_40px_-28px_rgba(19,32,26,0.55)]">
      <div className={compact ? 'relative h-44' : 'relative h-56 sm:h-64'}>
        {online ? (
          <iframe
            title={`Map to ${name}`}
            src={embedUrl(destination)}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : (
          <div className="absolute inset-0 bg-[#EEF3EA] [background-image:linear-gradient(#13201A0d_1px,transparent_1px),linear-gradient(90deg,#13201A0d_1px,transparent_1px)] [background-size:28px_28px]">
            <div className="absolute inset-0 grid place-items-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-[#2E7D32] text-white shadow-lg"><MapPin size={26} /></span>
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          <span className="rounded-full border border-white/60 bg-white/75 px-3 py-1.5 text-[13px] font-extrabold text-[#13201A] backdrop-blur-md">
            {name}
          </span>
          {!online && <span className="rounded-full bg-[#13201A]/80 px-3 py-1.5 text-[12px] font-bold text-white backdrop-blur-md">Offline · follow the arrow</span>}
        </div>
      </div>

      <div className="grid gap-4 p-4 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="relative mx-auto grid h-32 w-32 place-items-center">
          <motion.div animate={{ rotate: dial }} transition={{ type: 'spring', stiffness: 60, damping: 14 }} className="absolute inset-0 rounded-full border-2 border-[#13201A]/10 bg-[radial-gradient(circle_at_50%_40%,#FFFFFF,#F1F5EE)]">
            <span className="absolute left-1/2 top-1.5 -translate-x-1/2 text-[11px] font-black text-[#C62828]">N</span>
            {bearing !== null && !arrived && (
              <motion.div animate={{ rotate: bearing }} transition={{ type: 'spring', stiffness: 70, damping: 15 }} className="absolute inset-0 grid place-items-center">
                <Navigation size={52} className="-rotate-45 fill-[#2E7D32] text-[#1B5E20]" strokeWidth={1.5} />
              </motion.div>
            )}
          </motion.div>
          {arrived && (
            <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="relative grid h-20 w-20 place-items-center rounded-full bg-[#2E7D32] text-white">
              <motion.span className="absolute inset-0 rounded-full border-2 border-[#2E7D32]" animate={{ scale: [1, 1.5], opacity: [0.8, 0] }} transition={{ duration: 1.4, repeat: Infinity }} />
              <MapPin size={30} />
            </motion.span>
          )}
          {!guiding && <LocateFixed size={34} className="relative text-[#13201A]/35" />}
        </div>

        <div className="min-w-0 text-center sm:text-left">
          {!guiding ? (
            <>
              <p className="text-[22px] font-extrabold leading-tight text-[#13201A]">Guide me there</p>
              <p className="mt-1 text-[14px] text-[#3D4A42]">Live arrow and distance from your GPS, even with no signal.</p>
            </>
          ) : arrived ? (
            <>
              <p className="text-[26px] font-extrabold leading-tight text-[#1B5E20]">You have arrived</p>
              <p className="mt-1 text-[14px] text-[#3D4A42]">The customer’s pin is within a few metres.</p>
            </>
          ) : distance !== null && bearing !== null ? (
            <>
              <p className="text-[34px] font-extrabold leading-none tabular-nums text-[#13201A]">{distanceText(distance)}</p>
              <p className="mt-1 text-[15px] font-semibold text-[#3D4A42]">Head {compassWord(bearing)}{fix && fix.accuracy > 40 ? ` · GPS ±${Math.round(fix.accuracy)} m` : ''}</p>
            </>
          ) : (
            <p className="text-[18px] font-bold text-[#3D4A42]">{problem || 'Finding you…'}</p>
          )}
          {problem && guiding && distance !== null && <p className="mt-1 text-[13px] text-[#B26A00]">{problem}</p>}
          <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
            {guiding ? (
              <button type="button" onClick={stop} className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-[#13201A]/15 bg-white px-4 text-[15px] font-bold"><Square size={15} /> Stop</button>
            ) : (
              <button type="button" onClick={() => void start()} className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] bg-[#2E7D32] px-5 text-[15px] font-extrabold text-white shadow-[0_10px_24px_-12px_rgba(46,125,50,0.9)]"><LocateFixed size={17} /> Start</button>
            )}
            <a href={directionsUrl(destination, 'two-wheeler')} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-[#13201A]/15 bg-white px-4 text-[15px] font-bold"><Bike size={17} /> Motorbike</a>
            <a href={directionsUrl(destination, 'driving')} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-[#13201A]/15 bg-white px-4 text-[15px] font-bold"><Car size={17} /> Car</a>
          </div>
        </div>
      </div>

      {directions && (
        <div className="mx-4 mb-4 flex gap-3 rounded-[16px] bg-[#FFF8E1] p-3">
          <Landmark size={18} className="mt-0.5 shrink-0 text-[#B26A00]" />
          <div className="min-w-0">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-[#8A5A00]">Landmarks</p>
            <p className="text-[15px] font-semibold text-[#13201A]">{directions}</p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-[#13201A]/8 px-4 py-2.5 text-[13px]">
        <span className="truncate font-mono text-[#3D4A42]">{pinText(destination)}</span>
        <span className="flex shrink-0 gap-1">
          <button type="button" onClick={() => void copy()} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] px-2.5 font-bold text-[#1B5E20]"><Copy size={15} /> {copied ? 'Copied' : 'Copy'}</button>
          <button type="button" onClick={() => void share()} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] px-2.5 font-bold text-[#1B5E20]"><Share2 size={15} /> Share</button>
        </span>
      </div>
    </section>
  );
}
