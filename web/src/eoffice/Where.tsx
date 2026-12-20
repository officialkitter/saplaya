'use client';

import { LocateFixed, MapPin } from 'lucide-react';
import { useState } from 'react';
import { DeliveryGuide } from '@/components/delivery/DeliveryGuide';
import type { Pin } from '@/lib/geo';
import { devicePosition, send } from './api';
import { Btn, Field, inputClass, Notice } from './ui';

type Where = { destination: Pin | null; directions: string | null };

/** Where an order goes: the guide when there is a pin, and for office quotations a quick way to set one. */
export function WhereTo({ quoteId, code, name, platform, canEdit, initial, onChanged }: {
  quoteId: string; code: string; name: string; platform: boolean; canEdit: boolean; initial: Where; onChanged?: () => void;
}) {
  const [where, setWhere] = useState<Where>(initial);
  const [editing, setEditing] = useState(false);
  const [pin, setPin] = useState('');
  const [directions, setDirections] = useState(initial.directions ?? '');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ tone: 'green' | 'red' | 'sun'; text: string } | null>(null);

  const save = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    setNote(null);
    try {
      const result = await send<Where>(`${code}: location`, `/eoffice/quotes/${quoteId}/location`, 'PUT', body);
      if (result.sent) {
        setWhere(result.data);
        setEditing(false);
        setPin('');
        onChanged?.();
      } else {
        setNote({ tone: 'sun', text: 'Saved on this phone. It will be sent when you are back online.' });
      }
    } catch (error) {
      setNote({ tone: 'red', text: (error as Error).message });
    } finally {
      setBusy('');
    }
  };

  const here = async () => {
    setBusy('here');
    const position = await devicePosition(12_000);
    setBusy('');
    if (!position) { setNote({ tone: 'red', text: 'Could not read this phone’s location. Allow location and try again.' }); return; }
    await save({ lat: position.latitude, lng: position.longitude, directions: directions.trim() }, 'here');
  };

  return (
    <div className="space-y-3">
      {where.destination ? (
        <DeliveryGuide destination={where.destination} name={name} directions={where.directions} />
      ) : (
        <div className="flex items-center gap-3 rounded-[14px] border border-dashed border-[#13201A]/20 bg-[#FCFBF7] px-4 py-3">
          <MapPin size={20} className="shrink-0 text-[#3D4A42]" />
          <p className="flex-1 text-[15px] text-[#3D4A42]">{platform ? 'The customer did not drop a map pin.' : 'No map pin yet.'}</p>
          {!platform && canEdit && !editing && <button type="button" onClick={() => setEditing(true)} className="min-h-[44px] shrink-0 rounded-[12px] px-3 font-bold text-[#1B5E20]">Add pin</button>}
        </div>
      )}
      {!platform && canEdit && where.destination && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="min-h-[40px] text-[14px] font-bold text-[#1B5E20] underline underline-offset-4">Change pin or landmarks</button>
      )}
      {editing && (
        <div className="space-y-3 rounded-[16px] border border-[#13201A]/12 bg-[#FCFBF7] p-4">
          <Field label="Map link or coordinates">
            <input value={pin} onChange={(event) => setPin(event.target.value)} placeholder="-6.1630, 35.7516 or a Google Maps link" className={inputClass()} inputMode="url" />
          </Field>
          <Field label="Landmarks">
            <input value={directions} onChange={(event) => setDirections(event.target.value)} maxLength={400} placeholder="Blue gate opposite the church" className={inputClass()} />
          </Field>
          {note && <Notice tone={note.tone}>{note.text}</Notice>}
          <div className="grid gap-2 sm:grid-cols-3">
            <Btn tone="green" busy={busy === 'save'} disabled={!pin.trim() && directions.trim() === (where.directions ?? '')} onClick={() => save(pin.trim() ? { pin, directions: directions.trim() } : { directions: directions.trim() }, 'save')}>Save</Btn>
            <Btn tone="ghost" busy={busy === 'here'} onClick={() => void here()}><LocateFixed size={17} /> I am at the customer</Btn>
            <Btn tone="ghost" onClick={() => { setEditing(false); setNote(null); }}>Close</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
