'use client';

import { Check, Mail, Pause, Phone, Play, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Guarded, PageHeader } from '@/components/admin/Guard';
import { SellerActivityView, lastActive, stallLine, type SellerActivity, type SellerSummary } from '@/components/admin/SellerPulse';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Bits';
import { Input } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { NavIcon } from '@/components/ui/NavIcon';
import { cn, timeAgo } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { can } from '@/lib/roles';
import { useMe, useToast } from '@/lib/store';
import { fetchAdmin } from '@/lib/supabase';
import { userFacingMessage } from '@/lib/user-facing-error';

type VendorApplication = {
  id: string; farm_name: string; contact_name: string; phone: string; email: string;
  market_name: string | null; stall_number: string | null; region_name: string | null; district_name: string | null;
  products: string | null; status: string; created_at: string;
};

type Filter = 'all' | 'selling' | 'quiet' | 'attention' | 'paused';
const QUIET_DAYS = 7;

/** Needs attention: open orders waiting, stock running low, or nothing live to sell. */
function needsAttention(vendor: SellerSummary) {
  return vendor.status === 'active' && (vendor.open_orders > 0 || vendor.listings_low > 0 || vendor.listings_live === 0);
}

function isQuiet(vendor: SellerSummary, now: number) {
  const last = lastActive(vendor);
  return vendor.status === 'active' && (last === null || now - last > QUIET_DAYS * 86_400_000);
}

function VendorsPage() {
  const me = useMe();
  const push = useToast((s) => s.push);
  const { formatPrice } = useGlobalMarket();
  const [vendors, setVendors] = useState<SellerSummary[] | null>(null);
  const [applications, setApplications] = useState<VendorApplication[]>([]);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<SellerActivity | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const canManage = !!me && can(me.role, 'suppliers.manage', me.permissions);

  const load = useCallback(async () => {
    setError('');
    try {
      const result = await fetchAdmin<{ vendors: SellerSummary[]; applications: VendorApplication[] }>('/admin/vendors');
      setVendors(result.vendors);
      setApplications(result.applications);
    } catch (loadError) {
      setError(userFacingMessage(loadError, 'Could not load vendors. Try again.'));
      setVendors([]);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const now = Date.now();
  const totals = useMemo(() => {
    const list = vendors ?? [];
    return {
      count: list.length,
      selling: list.filter((v) => v.status === 'active').length,
      salesToday: list.reduce((sum, v) => sum + Number(v.sales_today), 0),
      sales30: list.reduce((sum, v) => sum + Number(v.sales_30d), 0),
      open: list.reduce((sum, v) => sum + v.open_orders, 0),
      attention: list.filter(needsAttention).length,
    };
  }, [vendors]);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return (vendors ?? []).filter((vendor) => {
      if (filter === 'selling' && vendor.status !== 'active') return false;
      if (filter === 'paused' && vendor.status !== 'suspended') return false;
      if (filter === 'attention' && !needsAttention(vendor)) return false;
      if (filter === 'quiet' && !isQuiet(vendor, now)) return false;
      if (!words) return true;
      return [vendor.name, vendor.market_name, vendor.stall_number, vendor.contact_name, vendor.region_name, vendor.district_name]
        .some((part) => part?.toLowerCase().includes(words));
    });
  }, [vendors, query, filter, now]);

  async function openVendor(id: string) {
    setBusy(id);
    try {
      setOpen(await fetchAdmin<SellerActivity>(`/admin/vendors/${id}/activity`));
    } catch (openError) {
      push(userFacingMessage(openError, 'Could not open this vendor.'), 'bad');
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(vendor: SellerSummary, status: 'active' | 'suspended') {
    setBusy(vendor.id);
    try {
      await fetchAdmin(`/admin/vendors/${vendor.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      push(status === 'active' ? `${vendor.name} is selling again.` : `${vendor.name} is paused. Their goods are hidden from shoppers.`, 'good');
      await load();
      if (open?.summary.id === vendor.id) setOpen(await fetchAdmin<SellerActivity>(`/admin/vendors/${vendor.id}/activity`));
    } catch (statusError) {
      push(userFacingMessage(statusError, 'Could not change this vendor.'), 'bad');
    } finally {
      setBusy(null);
    }
  }

  async function decide(application: VendorApplication, decision: 'approve' | 'reject') {
    setBusy(application.id);
    try {
      await fetchAdmin(`/admin/applications/${application.id}/${decision}`, { method: 'POST' });
      push(decision === 'approve' ? `${application.farm_name} approved. A Vendor portal invitation is on its way to ${application.email}.` : `${application.farm_name} declined.`, 'good');
      await load();
    } catch (decideError) {
      push(userFacingMessage(decideError, 'Could not save this decision.'), 'bad');
    } finally {
      setBusy(null);
    }
  }

  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'selling', label: 'Selling' },
    { id: 'attention', label: `Needs attention (${totals.attention})` },
    { id: 'quiet', label: `Quiet for ${QUIET_DAYS}+ days` },
    { id: 'paused', label: 'Paused' },
  ];

  return (
    <div>
      <PageHeader
        title="Market vendors"
        subtitle="Market to door: every vendor selling through Saplaya, what they sell, and how they are doing."
        actions={<Button variant="soft" onClick={() => void load()} icon={<RefreshCw size={18} />}>Refresh</Button>}
      />

      <section className="glass-surface mb-6 grid grid-cols-2 divide-line rounded-[1.75rem] lg:grid-cols-4 lg:divide-x">
        <div className="p-4 sm:p-5"><p className="text-[15px] font-semibold text-ink-mute">Vendors selling</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{totals.selling} <span className="text-base text-ink-mute">of {totals.count}</span></p></div>
        <div className="p-4 sm:p-5"><p className="text-[15px] font-semibold text-ink-mute">Vendor sales today</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{formatPrice(totals.salesToday)}</p></div>
        <div className="p-4 sm:p-5"><p className="text-[15px] font-semibold text-ink-mute">Vendor sales, 30 days</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{formatPrice(totals.sales30)}</p></div>
        <div className="p-4 sm:p-5"><p className="text-[15px] font-semibold text-ink-mute">Open vendor orders</p><p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{totals.open}</p></div>
      </section>

      {applications.length > 0 && (
        <section id="applications" className="glass-surface mb-6 rounded-[1.75rem] p-4 sm:p-6">
          <h2 className="font-display text-xl font-extrabold">Vendors asking to join ({applications.length})</h2>
          <ul className="mt-4 divide-y divide-line">
            {applications.map((application) => (
              <li key={application.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-bold">{application.farm_name} <span className="font-semibold text-ink-mute">· {stallLine({ market_name: application.market_name, stall_number: application.stall_number }) || 'Market not given'}</span></p>
                  <p className="text-sm text-ink-mute">{application.contact_name} · {application.phone} · sells {application.products ?? 'not given'} · applied {timeAgo(Date.parse(application.created_at))}</p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy === application.id} onClick={() => void decide(application, 'approve')} icon={<Check size={16} />}>Approve</Button>
                    <Button size="sm" variant="soft" disabled={busy === application.id} onClick={() => void decide(application, 'reject')} icon={<X size={16} />}>Decline</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[16rem] flex-1">
          <span className="sr-only">Search vendors</span>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-mute" aria-hidden />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, market, stall or area" className="pl-10" />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show vendors">
          {FILTERS.map((option) => (
            <button key={option.id} type="button" aria-pressed={filter === option.id} onClick={() => setFilter(option.id)}
              className={cn('min-h-10 rounded-full px-3.5 text-sm font-bold transition', filter === option.id ? 'bg-leaf text-white' : 'bg-white text-ink-soft ring-1 ring-line hover:bg-leaf-soft')}>
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mb-4 rounded-2xl bg-[#FFEBEE] p-3 font-semibold text-[#B71C1C]">{error}</p>}

      {vendors === null ? (
        <div className="glass-surface h-40 animate-pulse rounded-[1.75rem]" aria-label="Loading vendors" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<NavIcon name="vendor" size={30} />}
          title={vendors.length === 0 ? 'No market vendors yet' : 'No vendor matches'}
          hint={vendors.length === 0 ? 'Vendors apply at /for-vendors. Approve them here and they get a Vendor portal invitation.' : 'Try another search or filter.'}
        />
      ) : (
        <div className="glass-surface overflow-x-auto rounded-[1.75rem]">
          <table className="w-full min-w-[56rem] text-left">
            <thead className="border-b border-line text-sm text-ink-mute">
              <tr>
                <th className="px-4 py-3 font-bold">Vendor</th>
                <th className="px-4 py-3 font-bold">Listings</th>
                <th className="px-4 py-3 font-bold">Orders 7 days</th>
                <th className="px-4 py-3 font-bold">Sales 30 days</th>
                <th className="px-4 py-3 font-bold">Open</th>
                <th className="px-4 py-3 font-bold">Last active</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((vendor) => {
                const last = lastActive(vendor);
                return (
                  <tr key={vendor.id} className="align-top">
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => void openVendor(vendor.id)} className="text-left font-bold text-leaf-deep underline-offset-4 hover:underline" disabled={busy === vendor.id}>{vendor.name}</button>
                      <p className="text-sm text-ink-mute">{stallLine(vendor) || 'Market not set'}{vendor.district_name ? ` · ${vendor.district_name}` : ''}</p>
                      {vendor.status === 'suspended' && <span className="mt-1 inline-block rounded-full bg-[#FFEBEE] px-2 py-0.5 text-xs font-extrabold text-[#B71C1C]">Paused</span>}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{vendor.listings_live} live{vendor.listings_low ? <span className="block text-sm font-bold text-[#8A5A00]">{vendor.listings_low} low</span> : null}</td>
                    <td className="px-4 py-3 tabular-nums">{vendor.orders_7d}</td>
                    <td className="px-4 py-3 font-bold tabular-nums">{formatPrice(Number(vendor.sales_30d))}</td>
                    <td className={cn('px-4 py-3 tabular-nums', vendor.open_orders > 0 && 'font-extrabold text-[#8A5A00]')}>{vendor.open_orders}</td>
                    <td className="px-4 py-3 text-sm">{last ? timeAgo(last) : 'Never'}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        {vendor.contact_phone && <a href={`tel:${vendor.contact_phone}`} aria-label={`Call ${vendor.name}`} className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-line hover:bg-leaf-soft"><Phone size={17} aria-hidden /></a>}
                        {vendor.contact_email && <a href={`mailto:${vendor.contact_email}`} aria-label={`Email ${vendor.name}`} className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-line hover:bg-leaf-soft"><Mail size={17} aria-hidden /></a>}
                        {canManage && (vendor.status === 'suspended'
                          ? <Button size="sm" variant="soft" disabled={busy === vendor.id} onClick={() => void setStatus(vendor, 'active')} icon={<Play size={15} />}>Resume</Button>
                          : <Button size="sm" variant="soft" disabled={busy === vendor.id} onClick={() => void setStatus(vendor, 'suspended')} icon={<Pause size={15} />}>Pause</Button>)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? open.summary.name : ''} wide>
        {open && (
          <div className="space-y-4">
            <p className="text-ink-soft">{stallLine(open.summary) || 'Market not set'}{open.summary.contact_name ? ` · ${open.summary.contact_name}` : ''}{open.summary.contact_phone ? ` · ${open.summary.contact_phone}` : ''} · joined {timeAgo(Date.parse(open.summary.joined_at))}</p>
            <SellerActivityView data={open} />
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function Page() {
  return (
    <Guarded perm="suppliers.view_all">
      <VendorsPage />
    </Guarded>
  );
}
