'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Fields';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { useGlobalMarket } from '@/lib/global-market';
import { deliveryFee } from '@/lib/stats';
import { useDB, useToast } from '@/lib/store';
import { fetchAdmin } from '@/lib/supabase';
import { DELIVERY_ETAS, type DeliveryEta } from '@/lib/types';
import { builtInOccasion, tanzaniaDay, type OccasionTheme } from '@/lib/occasions';

/** Packaging may add up to ten times the base price, for care and logistics (matches the server). */
const MAX_PACKAGE_PERCENT = 1000;

type GatewayStatus = {
  mode: 'explicit' | 'legacy';
  environment: 'live' | 'test';
  web_return_configured: boolean;
  providers: { id: string; label: string; methods: string[]; currencies: string[]; ready: boolean; reason?: string }[];
};

function PaymentGatewayPanel() {
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [error, setError] = useState('');
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  useEffect(() => {
    let active = true;
    fetchAdmin<GatewayStatus>('/admin/payments/gateway-status')
      .then((result) => { if (active) setStatus(result); })
      .catch((cause) => { if (active) setError(userFacingMessage(cause, 'Could not load payment gateway status.')); });
    return () => { active = false; };
  }, []);

  async function verifyPaymentNotifications() {
    setNotificationBusy(true);
    setError('');
    setNotificationMessage('');
    try {
      const result = await fetchAdmin<{ already_registered: boolean; replaced: boolean }>(
        '/admin/payments/pesapal/register-ipn',
        { method: 'POST' },
      );
      setNotificationMessage(result.replaced
        ? 'Payment notifications are now connected to the current backend.'
        : result.already_registered
          ? 'Payment notifications are already connected to the current backend.'
          : 'Payment notifications are registered for this backend.');
      setStatus(await fetchAdmin<GatewayStatus>('/admin/payments/gateway-status'));
    } catch (cause) {
      setError(userFacingMessage(cause, 'Could not verify payment notifications.'));
    } finally {
      setNotificationBusy(false);
    }
  }

  return (
    <Panel title="Payment gateway" subtitle="Providers, currencies and keys are set on the server. Secrets are never shown here.">
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!status && !error && <p className="text-sm text-ink-mute">Checking payment providers…</p>}
      {status && (
        <div className="space-y-3">
          <p className="flex flex-wrap gap-2 text-xs font-bold">
            <span className={`rounded-full px-3 py-1 ${status.environment === 'live' ? 'bg-leaf-soft text-leaf-deep' : 'bg-amber-100 text-amber-900'}`}>
              {status.environment === 'live' ? 'Live configuration' : 'Test mode'}
            </span>
            {!status.web_return_configured && <span className="rounded-full bg-red-50 px-3 py-1 text-red-800">Web return URL missing</span>}
          </p>
          {status.providers.length === 0 && <p className="text-sm text-ink-mute">No online payment provider is configured. Customers can only pay on delivery.</p>}
          <ul className="space-y-2">
            {status.providers.map((provider, index) => (
              <li key={provider.id} className="rounded-xl border border-line p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">{index + 1}. {provider.label}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${provider.ready ? 'bg-leaf-soft text-leaf-deep' : 'bg-red-50 text-red-800'}`}>
                    {provider.ready ? 'Configured' : 'Not ready'}
                  </span>
                </div>
                <p className="mt-1 break-words text-xs text-ink-mute">{provider.currencies.join(', ')} · {provider.methods.join(' · ')}</p>
                {provider.reason && <p className="mt-1 text-xs text-red-800">{provider.reason}</p>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-mute">Checkout uses the first ready provider that accepts the customer&apos;s currency unless the customer picks another.</p>
          <p className="text-xs text-ink-mute">Configuration checks do not verify account activation, merchant capabilities or successful payment delivery. Confirm these in each provider&apos;s dashboard before going live.</p>
          {status.providers.some((provider) => provider.id === 'pesapal') && (
            <div className="space-y-2 rounded-xl border border-line bg-white/70 p-3">
              <p className="text-sm font-bold">Payment notifications</p>
              <p className="text-xs leading-5 text-ink-mute">Verify that payment updates are registered to the current public backend. This is required to confirm completed payments.</p>
              <Button type="button" size="sm" onClick={verifyPaymentNotifications} disabled={notificationBusy}>
                {notificationBusy ? 'Verifying…' : 'Verify payment notifications'}
              </Button>
              {notificationMessage && <p role="status" className="text-xs font-semibold text-leaf-deep">{notificationMessage}</p>}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

type AdminOccasion = { id: string; title: string; message: string; theme: OccasionTheme; starts_on: string; ends_on: string; active: boolean };
const OCCASION_THEMES: { value: OccasionTheme; label: string }[] = [
  { value: 'eid', label: 'Eid or Maulid (crescent)' },
  { value: 'celebration', label: 'Celebration (gold star)' },
  { value: 'national', label: 'National day (flag stripe)' },
  { value: 'christmas', label: 'Christmas (falling stars)' },
  { value: 'new_year', label: 'New Year (confetti)' },
];

/** Days whose dates are announced each year (Eid, Easter, Maulid) or special days of our own. */
function OccasionsPanel() {
  const push = useToast((s) => s.push);
  const [items, setItems] = useState<AdminOccasion[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [theme, setTheme] = useState<OccasionTheme>('eid');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const today = tanzaniaDay();
  const builtIn = builtInOccasion(today);

  useEffect(() => {
    fetchAdmin<AdminOccasion[]>('/admin/occasions').then(setItems).catch(() => setItems([]));
  }, []);

  async function add() {
    if (busy) return;
    setBusy(true);
    try {
      const created = await fetchAdmin<AdminOccasion>('/admin/occasions', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), message: message.trim(), theme, starts_on: from, ends_on: to || from }),
      });
      setItems((current) => [...current, created].sort((a, b) => a.starts_on.localeCompare(b.starts_on)));
      setTitle(''); setMessage(''); setFrom(''); setTo('');
      push(`${created.title} will show on the site from ${created.starts_on}.`);
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the special day.'), 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(item: AdminOccasion) {
    try {
      const updated = await fetchAdmin<AdminOccasion>(`/admin/occasions/${item.id}`, { method: 'PATCH', body: JSON.stringify({ active: !item.active }) });
      setItems((current) => current.map((entry) => (entry.id === updated.id ? updated : entry)));
    } catch (error) {
      push(userFacingMessage(error, 'Could not update the special day.'), 'bad');
    }
  }

  return (
    <Panel title="Holidays and special days" subtitle="Tanzania's fixed public holidays, Christmas and the New Year show automatically. Announce days whose dates change, such as Eid, Easter or Maulid, here.">
      <p className="rounded-2xl bg-leaf-soft p-3 text-sm text-leaf-deep">
        {builtIn ? <>Showing today: <b>{builtIn.title}</b> until {builtIn.ends_on}.</> : 'No built-in holiday today.'}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Eid Mubarak" maxLength={80} /></Field>
        <Field label="Look">
          <select value={theme} onChange={(e) => setTheme(e.target.value as OccasionTheme)} className="h-12 w-full rounded-2xl border-2 border-line bg-white px-4 text-[16px]">
            {OCCASION_THEMES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2"><Field label="Message (optional)"><Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Wishing you and your family peace and plenty." maxLength={160} /></Field></div>
        <Field label="First day"><Input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Last day"><Input type="date" value={to} min={from || today} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button disabled={busy || title.trim().length < 2 || !from} onClick={() => { void add(); }}>{busy ? 'Saving…' : 'Announce day'}</Button>
      </div>
      {items.length > 0 && (
        <ul className="mt-5 divide-y divide-line rounded-2xl border border-line">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className={`truncate font-bold ${item.active ? 'text-ink' : 'text-ink-mute line-through'}`}>{item.title}</p>
                <p className="text-sm text-ink-mute">{item.starts_on}{item.ends_on !== item.starts_on ? ` to ${item.ends_on}` : ''}</p>
              </div>
              <Button size="sm" variant="soft" onClick={() => { void toggle(item); }}>{item.active ? 'Hide' : 'Show'}</Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SettingsPage() {
  const { formatPrice } = useGlobalMarket();
  const saved = useDB((s) => s.settings);
  const saveSettings = useDB((s) => s.saveSettings);
  const push = useToast((s) => s.push);

  const [f, setF] = useState({ ...saved });
  const [km, setKm] = useState(3);
  const [saving, setSaving] = useState(false);
  useEffect(() => setF({ ...saved }), [saved]);

  const num = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: Number(e.target.value) }));
  const setRate = (kind: 'emergencyDelivery' | 'customDelivery', key: keyof typeof f.emergencyDelivery, value: string) => {
    setF((previous) => ({ ...previous, [kind]: { ...previous[kind], [key]: Number(value) } }));
  };
  const setEmergency = (key: keyof typeof f.emergencyDelivery, value: string) => setRate('emergencyDelivery', key, value);
  const setCustom = (key: keyof typeof f.customDelivery, value: string) => setRate('customDelivery', key, value);
  const rateExample = (rates: typeof f.emergencyDelivery, km: number, kg: number) => {
    const raw = Math.max(rates.baseFee + rates.perKm * km + rates.perKg * kg, rates.minFee);
    return Math.ceil(raw / 500) * 500;
  };
  const setDeliveryFee = (eta: Exclude<DeliveryEta, 'emergency' | 'custom'>, value: string) => {
    const fee = value === '' ? null : Number(value);
    setF((previous) => ({
      ...previous,
      deliveryOptionFees: { ...previous.deliveryOptionFees, [eta]: fee },
    }));
  };
  const setTierPercentage = (tier: keyof typeof f.tierPricePercentages, value: string) => {
    setF((previous) => ({
      ...previous,
      tierPricePercentages: { ...previous.tierPricePercentages, [tier]: Number(value) },
    }));
  };
  const setPackagePercentage = (pkg: keyof typeof f.packagePercentages, value: string) => {
    setF((previous) => ({
      ...previous,
      packagePercentages: { ...previous.packagePercentages, [pkg]: Number(value) },
    }));
  };
  const fee = deliveryFee(km, f);
  const valid = f.freeRadiusKm >= 0 && f.midRadiusKm > f.freeRadiusKm && f.midFee >= 0 && f.farFee >= f.midFee && f.commissionPct >= 0 && f.commissionPct <= 40
    && f.tierPricePercentages.wholesale > f.tierPricePercentages.bulk
    && f.tierPricePercentages.bulk > f.tierPricePercentages.mega_bulk
    && Object.values(f.tierPricePercentages).every((percent) => Number.isFinite(percent) && percent >= 1 && percent <= 99)
    && Object.values(f.packagePercentages).every((percent) => Number.isInteger(percent) && percent >= 0 && percent <= MAX_PACKAGE_PERCENT)
    && Object.values(f.emergencyDelivery).every((amount) => Number.isSafeInteger(amount) && amount >= 0)
    && Object.values(f.customDelivery).every((amount) => Number.isSafeInteger(amount) && amount >= 0)
    && Object.values(f.deliveryOptionFees).every((price) => price === null || (Number.isSafeInteger(price) && price >= 0));

  async function save() {
    setSaving(true);
    try {
      await saveSettings(f);
      push('Settings saved.');
    } catch (error) {
      push(userFacingMessage(error, 'Could not save settings.'), 'bad');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Price tiers, delivery rules, and what Saplaya keeps from each sale. Only authorized owners and administrators can change these." />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel title="Automatic volume pricing" subtitle="All tiers are calculated from the retail price, rounded to the nearest TZS, and applied to approved prices when these rules change.">
          <div className="grid gap-4 sm:grid-cols-3">
            {([
              ['wholesale', 'Wholesale'],
              ['bulk', 'Bulk'],
              ['mega_bulk', 'Mega-bulk'],
            ] as const).map(([tier, label]) => (
              <Field
                key={tier}
                label={`${label} · ${f.tierPricePercentages[tier]}% of retail`}
                error={tier === 'wholesale' && f.tierPricePercentages.wholesale <= f.tierPricePercentages.bulk
                  ? 'Wholesale must exceed the bulk percentage.'
                  : tier === 'bulk' && f.tierPricePercentages.bulk <= f.tierPricePercentages.mega_bulk
                    ? 'Bulk must exceed the mega-bulk percentage.'
                    : undefined}
              >
                <Input
                  type="number"
                  min={1}
                  max={99}
                  step="0.1"
                  value={f.tierPricePercentages[tier]}
                  onChange={(event) => setTierPercentage(tier, event.target.value)}
                />
              </Field>
            ))}
          </div>
          <p className="mt-4 rounded-xl bg-leaf-soft p-3 text-sm text-leaf-deep">
            At the default rates, wholesale is 70% of retail, bulk is 65%, and mega-bulk is 55%.
          </p>
          <h3 className="mt-6 text-sm font-extrabold text-ink">Packages</h3>
          <p className="mt-1 text-sm text-ink-soft">Essential is the normal price. Classic and Premium add this percentage to the unit price; the server applies it at checkout. Private: shoppers only see the amount each upgrade adds, never the percentage. Up to {MAX_PACKAGE_PERCENT.toLocaleString('en')}% to cover extra care and logistics.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {([
              ['classic', 'Classic'],
              ['premium', 'Premium'],
            ] as const).map(([pkg, label]) => (
              <Field
                key={pkg}
                label={`${label} · +${f.packagePercentages[pkg]}%`}
                error={Number.isInteger(f.packagePercentages[pkg]) && f.packagePercentages[pkg] >= 0 && f.packagePercentages[pkg] <= MAX_PACKAGE_PERCENT ? undefined : `Use a whole number from 0 to ${MAX_PACKAGE_PERCENT.toLocaleString('en')}.`}
              >
                <Input
                  type="number"
                  min={0}
                  max={MAX_PACKAGE_PERCENT}
                  step="1"
                  value={f.packagePercentages[pkg]}
                  onChange={(event) => setPackagePercentage(pkg, event.target.value)}
                />
              </Field>
            ))}
          </div>
        </Panel>
        <Panel title="Delivery prices" subtitle="The app and the server use these tiers to price every order.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Free delivery up to (km)"><Input type="number" min={0} value={f.freeRadiusKm} onChange={num('freeRadiusKm')} /></Field>
            <Field label="Standard delivery up to (km)" error={f.midRadiusKm <= f.freeRadiusKm ? 'Must be larger than the free distance.' : undefined}><Input type="number" min={0} value={f.midRadiusKm} onChange={num('midRadiusKm')} /></Field>
            <Field label="Standard delivery price"><CurrencyInput min={0} value={f.midFee} onValueChange={(value) => setF((current) => ({ ...current, midFee: Number(value) }))} /></Field>
            <Field label="Far delivery price" error={f.farFee < f.midFee ? 'Should not be less than the standard price.' : undefined}><CurrencyInput min={0} value={f.farFee} onValueChange={(value) => setF((current) => ({ ...current, farFee: Number(value) }))} /></Field>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Field label="Saplaya keeps (% of each sale)" error={f.commissionPct > 40 ? 'Keep this under 40%.' : undefined}><Input type="number" min={0} max={40} value={f.commissionPct} onChange={num('commissionPct')} /></Field>
            <Field label="Smallest bulk order for new products"><Input type="number" min={1} value={f.wholesaleMinDefault} onChange={num('wholesaleMinDefault')} /></Field>
          </div>
          <div className="mt-6 flex justify-end">
            <Button icon={<Save size={20} />} disabled={!valid || saving} onClick={() => { void save(); }}>{saving ? 'Saving…' : 'Save settings'}</Button>
          </div>
        </Panel>

        <Panel title="Bulk delivery timeframes" subtitle="Configure timeframes for bulk and mega-bulk orders.">
          <div className="grid gap-4 sm:grid-cols-2">
            {DELIVERY_ETAS.flatMap((option) => (option.value === 'morning' || option.value === 'evening' || option.value === 'emergency' || option.value === 'custom' ? [] : [{ ...option, value: option.value }])).map((option) => (
              <Field key={option.value} label={`${option.title} surcharge`}>
                <CurrencyInput
                  min={0}
                  value={f.deliveryOptionFees[option.value] ?? ''}
                  onValueChange={(value) => setDeliveryFee(option.value, value)}
                  placeholder="Not available"
                />
              </Field>
            ))}
          </div>
          <div className="mt-6 flex justify-end">
            <Button icon={<Save size={20} />} disabled={!valid || saving} onClick={() => { void save(); }}>{saving ? 'Saving…' : 'Save delivery prices'}</Button>
          </div>
        </Panel>

        <Panel title="Emergency delivery" subtitle="24 hours a day, a dedicated rider and extra care. Keep it the dearest option. Shoppers see only the total for their basket; these rates stay private.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Base charge"><CurrencyInput min={0} value={f.emergencyDelivery.baseFee} onValueChange={(value) => setEmergency('baseFee', value)} /></Field>
            <Field label="Per kilometre"><CurrencyInput min={0} value={f.emergencyDelivery.perKm} onValueChange={(value) => setEmergency('perKm', value)} /></Field>
            <Field label="Per kg of load" hint="Pieces, bunches and packs count as an estimated weight."><CurrencyInput min={0} value={f.emergencyDelivery.perKg} onValueChange={(value) => setEmergency('perKg', value)} /></Field>
            <Field label="Minimum charge"><CurrencyInput min={0} value={f.emergencyDelivery.minFee} onValueChange={(value) => setEmergency('minFee', value)} /></Field>
          </div>
          <p className="mt-4 rounded-xl border-2 border-sun bg-sun-soft p-3 text-sm text-ink">
            Examples, rounded up to the next TZS 500: 3 km with 5 kg is <strong>{formatPrice(rateExample(f.emergencyDelivery, 3, 5))}</strong>; 10 km with 40 kg is <strong>{formatPrice(rateExample(f.emergencyDelivery, 10, 40))}</strong>.
          </p>
          <div className="mt-6 flex justify-end">
            <Button icon={<Save size={20} />} disabled={!valid || saving} onClick={() => { void save(); }}>{saving ? 'Saving…' : 'Save emergency rates'}</Button>
          </div>
        </Panel>

        <Panel title="Custom time delivery" subtitle="The shopper picks a half hour between 07:00 and 19:00, at least two hours ahead. Priced between the windows and emergency; rates stay private.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Base charge"><CurrencyInput min={0} value={f.customDelivery.baseFee} onValueChange={(value) => setCustom('baseFee', value)} /></Field>
            <Field label="Per kilometre"><CurrencyInput min={0} value={f.customDelivery.perKm} onValueChange={(value) => setCustom('perKm', value)} /></Field>
            <Field label="Per kg of load" hint="Pieces, heads, bunches and packs count as an estimated weight."><CurrencyInput min={0} value={f.customDelivery.perKg} onValueChange={(value) => setCustom('perKg', value)} /></Field>
            <Field label="Minimum charge"><CurrencyInput min={0} value={f.customDelivery.minFee} onValueChange={(value) => setCustom('minFee', value)} /></Field>
          </div>
          <p className="mt-4 rounded-xl border-2 border-leaf bg-leaf-soft p-3 text-sm text-ink">
            Examples: 3 km with 5 kg is <strong>{formatPrice(rateExample(f.customDelivery, 3, 5))}</strong> (emergency {formatPrice(rateExample(f.emergencyDelivery, 3, 5))}); 10 km with 40 kg is <strong>{formatPrice(rateExample(f.customDelivery, 10, 40))}</strong>.
          </p>
          {rateExample(f.customDelivery, 3, 5) >= rateExample(f.emergencyDelivery, 3, 5) && (
            <p className="mt-2 text-sm font-bold text-red-700">Custom delivery should cost less than emergency delivery.</p>
          )}
          <div className="mt-6 flex justify-end">
            <Button icon={<Save size={20} />} disabled={!valid || saving} onClick={() => { void save(); }}>{saving ? 'Saving…' : 'Save custom rates'}</Button>
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel title="Try a customer" subtitle={`Distance from ${f.hubName}`}>
            <input type="range" min={0} max={15} step={0.5} value={km} onChange={(e) => setKm(Number(e.target.value))} aria-label="Distance in kilometres" className="h-3 w-full accent-[#2E7D32]" />
            <div className="mt-3 flex items-baseline justify-between">
              <p className="font-display text-2xl font-extrabold">{km} km</p>
              <p className={`font-display text-2xl font-extrabold ${fee === 0 ? 'text-leaf' : 'text-ink'}`}>{fee === 0 ? 'Free delivery' : formatPrice(fee)}</p>
            </div>
            <p className="mt-2 text-sm text-ink-mute">{fee === 0 ? 'The customer sees the cheerful scooter banner in their basket.' : 'The customer sees this price before they order.'}</p>
          </Panel>

          <OccasionsPanel />

          <PaymentGatewayPanel />
        </div>
      </div>
    </>
  );
}

export default function Settings() {
  return (
    <Guarded perm="settings.manage">
      <SettingsPage />
    </Guarded>
  );
}
