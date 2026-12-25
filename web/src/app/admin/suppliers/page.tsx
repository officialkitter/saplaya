'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, GitMerge, Mail, MapPin, Pause, Phone, Play, Plus, Sprout, X } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useEffect, useMemo, useState } from 'react';
import { Guarded, PageHeader } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Bits';
import { Field, Input, Select } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { cn, timeAgo } from '@/lib/format';
import { duplicateFarmGroups, mergeSourceIdsForTarget, visibleFarms } from '@/lib/farm-duplicates';
import { useGlobalMarket } from '@/lib/global-market';
import { can } from '@/lib/roles';
import { countsAsSale, orderTotal } from '@/lib/stats';
import { useDB, useScope, useToast } from '@/lib/store';
import { fetchAdmin } from '@/lib/supabase';
import type { Application, Supplier, SupplierStatus } from '@/lib/types';

type LocationOption = { code: string; name: string };

const FARM_STATUS: Record<SupplierStatus, { label: string; cls: string }> = {
  active: { label: 'Selling', cls: 'bg-leaf-soft text-leaf-deep' },
  pending: { label: 'Waiting', cls: 'bg-sun-soft text-[#8A5A00]' },
  suspended: { label: 'Paused', cls: 'bg-[#FFEBEE] text-[#B71C1C]' },
};

function supplierLocation(supplier: Supplier) {
  return [supplier.districtName, supplier.regionName || supplier.region, supplier.countryName]
    .filter((part, index, parts) => !!part && parts.indexOf(part) === index)
    .join(', ');
}

function applicationLocation(application: Application) {
  return [application.districtName, application.regionName || application.region, application.countryName]
    .filter((part, index, parts) => !!part && parts.indexOf(part) === index)
    .join(', ');
}

function Farms() {
  const { formatPrice } = useGlobalMarket();
  const { me, suppliers, products, orders } = useScope();
  const applications = useDB((s) => s.applications);
  const farmApplications = useMemo(() => applications.filter((application) => application.channel !== 'market'), [applications]);
  const decide = useDB((s) => s.decideApplication);
  const deleteDeclinedApplication = useDB((s) => s.deleteDeclinedApplication);
  const setSupplierStatus = useDB((s) => s.setSupplierStatus);
  const setSupplierCoordinates = useDB((s) => s.setSupplierCoordinates);
  const setSupplierLocation = useDB((s) => s.setSupplierLocation);
  const mergeSuppliers = useDB((s) => s.mergeSuppliers);
  const archiveSupplier = useDB((s) => s.archiveSupplier);
  const addSupplier = useDB((s) => s.addSupplier);
  const push = useToast((s) => s.push);

  const [tab, setTab] = useState<'farms' | 'applications'>('farms');
  const [adding, setAdding] = useState(false);
  const [toggle, setToggle] = useState<Supplier | null>(null);
  const [deletingApplication, setDeletingApplication] = useState<Application | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [locationEditing, setLocationEditing] = useState<Supplier | null>(null);
  const [areaEditing, setAreaEditing] = useState<Supplier | null>(null);
  const [mergeCandidates, setMergeCandidates] = useState<Supplier[] | null>(null);
  const [mergeSourceIds, setMergeSourceIds] = useState<string[]>([]);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [archiveFarm, setArchiveFarm] = useState<Supplier | null>(null);
  const [farmActionBusy, setFarmActionBusy] = useState(false);
  const [coordinates, setCoordinates] = useState({ latitude: '', longitude: '' });
  const [areaForm, setAreaForm] = useState({
    countryCode: '', countryName: '', regionCode: '', regionName: '', districtCode: '', districtName: '',
  });
  const [form, setForm] = useState({
    name: '', countryCode: '', countryName: '', regionCode: '', regionName: '',
    districtCode: '', districtName: '', contactName: '', contactEmail: '', contactPhone: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [countries, setCountries] = useState<LocationOption[]>([]);
  const [regions, setRegions] = useState<LocationOption[]>([]);
  const [districts, setDistricts] = useState<LocationOption[]>([]);
  const [areaRegions, setAreaRegions] = useState<LocationOption[]>([]);
  const [areaDistricts, setAreaDistricts] = useState<LocationOption[]>([]);

  useEffect(() => {
    if (window.location.hash === '#applications') setTab('applications');
  }, []);
  useEffect(() => {
    void fetchAdmin<LocationOption[]>('/locations/countries')
      .then(setCountries)
      .catch((error: unknown) => push(userFacingMessage(error, 'Could not load countries.'), 'bad'));
  }, [push]);
  useEffect(() => {
    let active = true;
    setAreaRegions([]);
    setAreaDistricts([]);
    if (!areaForm.countryCode) return () => { active = false; };
    void fetchAdmin<LocationOption[]>(`/locations/countries/${encodeURIComponent(areaForm.countryCode)}/regions`)
      .then((options) => { if (active) setAreaRegions(options); })
      .catch((error: unknown) => { if (active) push(userFacingMessage(error, 'Could not load farm regions.'), 'bad'); });
    return () => { active = false; };
  }, [areaForm.countryCode, push]);
  useEffect(() => {
    let active = true;
    setAreaDistricts([]);
    if (!areaForm.countryCode || !areaForm.regionCode) return () => { active = false; };
    void fetchAdmin<LocationOption[]>(`/locations/countries/${encodeURIComponent(areaForm.countryCode)}/regions/${encodeURIComponent(areaForm.regionCode)}/districts`)
      .then((options) => { if (active) setAreaDistricts(options); })
      .catch((error: unknown) => { if (active) push(userFacingMessage(error, 'Could not load farm districts.'), 'bad'); });
    return () => { active = false; };
  }, [areaForm.countryCode, areaForm.regionCode, push]);

  const stats = useMemo(
    () =>
      new Map(
        suppliers.map((s) => {
          const mine = orders.filter((o) => o.supplierId === s.id);
          return [s.id, {
            products: products.filter((p) => p.supplierId === s.id).length,
            open: mine.filter((o) => o.status === 'pending' || o.status === 'packing').length,
            sales: mine.filter(countsAsSale).reduce((n, o) => n + orderTotal(o), 0),
          }];
        })
      ),
    [suppliers, products, orders]
  );
  // Farms only: market vendors are looked after on the Market vendors page.
  const farms = useMemo(() => visibleFarms(suppliers).filter((supplier) => supplier.channel !== 'market'), [suppliers]);
  const duplicateGroups = useMemo(() => duplicateFarmGroups(suppliers), [suppliers]);

  if (!me) return null;
  const canManage = can(me.role, 'suppliers.manage', me.permissions);
  const canManageRecords = !me.supplierId && ['platform_owner', 'administrator', 'platform_admin'].includes(me.role);
  const canDeleteApplication = canManage && !me.supplierId && can(me.role, 'settings.manage', me.permissions);
  const newApps = farmApplications.filter((a) => a.status === 'new').length;
  const sorted = [...farmApplications].sort((a, b) => (a.status === 'new' ? -1 : 1) - (b.status === 'new' ? -1 : 1) || b.at - a.at);

  async function saveFarm() {
    const err: Record<string, string> = {};
    if (form.name.trim().length < 2) err.name = 'Enter the farm name.';
    if (!form.countryCode) err.countryCode = 'Choose a country.';
    if (form.regionName.trim().length < 2) err.regionName = 'Choose or enter a region or state.';
    if (form.regionName.trim().length > 100) err.regionName = 'Region or state must be 100 characters or fewer.';
    if (form.districtName.trim().length > 100) err.districtName = 'District or city must be 100 characters or fewer.';
    if (form.contactName.trim().length < 2) err.contactName = 'Enter the owner’s name.';
    if (!/^\S+@\S+\.\S+$/.test(form.contactEmail)) err.contactEmail = 'Check the email address. We send the sign-in link here.';
    if (form.contactPhone.trim().length < 9) err.contactPhone = 'Enter a phone number.';
    setErrors(err);
    if (Object.keys(err).length) return;
    try {
      await addSupplier({
        ...form, name: form.name.trim(), regionCode: form.regionCode
          || form.regionName.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-')
          || form.regionName.trim().toUpperCase(),
        contactName: form.contactName.trim(), contactEmail: form.contactEmail.trim(),
        districtCode: form.districtCode || null, districtName: form.districtName || null,
      });
      push(`${form.name.trim()} was added. A sign-in link was sent to ${form.contactEmail.trim()}.`);
      setForm({
        name: '', countryCode: '', countryName: '', regionCode: '', regionName: '',
        districtCode: '', districtName: '', contactName: '', contactEmail: '', contactPhone: '',
      });
      setAdding(false);
    } catch (error) {
      push(userFacingMessage(error, 'Could not add this farm.'), 'bad');
    }
  }

  async function saveCoordinates() {
    if (!locationEditing) return;
    const latitude = Number(coordinates.latitude);
    const longitude = Number(coordinates.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      push('Enter a valid farm latitude and longitude.', 'bad');
      return;
    }
    try {
      await setSupplierCoordinates(locationEditing.id, latitude, longitude);
      push(`GPS coordinates saved for ${locationEditing.name}.`);
      setLocationEditing(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not save farm coordinates.'), 'bad');
    }
  }

  async function saveArea() {
    if (!areaEditing) return;
    if (!areaForm.countryCode || !areaForm.regionName.trim() || areaForm.regionName.trim().length > 100
      || areaForm.districtName.trim().length > 100) {
      push('Choose a country and provide a region. Location names must be 100 characters or fewer.', 'bad');
      return;
    }
    try {
      await setSupplierLocation(areaEditing.id, {
        ...areaForm,
        regionCode: areaForm.regionCode || areaForm.regionName.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-')
          || areaForm.regionName.trim().toUpperCase(),
        districtCode: areaForm.districtName.trim() ? (areaForm.districtCode || areaForm.districtName.trim()) : null,
        districtName: areaForm.districtName.trim() || null,
      });
      push(`Operation area saved for ${areaEditing.name}.`);
      setAreaEditing(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not save this farm’s operation area.'), 'bad');
    }
  }

  async function decideApplication(id: string, decision: 'approved' | 'rejected', farmName: string, email: string) {
    try {
      const invitedEmail = await decide(id, decision);
      push(decision === 'approved'
        ? `${farmName} is approved. A sign-in link was sent to ${invitedEmail ?? email}.`
        : `${farmName} was declined.`, decision === 'approved' ? 'good' : 'info');
    } catch (error) {
      push(userFacingMessage(error, 'Could not update this application.'), 'bad');
    }
  }

  async function toggleSupplier() {
    if (!toggle) return;
    const next = toggle.status === 'suspended' ? 'active' : 'suspended';
    try {
      await setSupplierStatus(toggle.id, next);
      push(next === 'active' ? `${toggle.name} is selling again.` : `${toggle.name} is paused.`, next === 'active' ? 'good' : 'info');
      setToggle(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not update this farm.'), 'bad');
    }
  }

  async function removeApplication() {
    if (!deletingApplication) return;
    setDeleting(true);
    try {
      await deleteDeclinedApplication(deletingApplication.id);
      push('Declined application deleted.');
      setDeletingApplication(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not delete this application.'), 'bad');
    } finally {
      setDeleting(false);
    }
  }

  async function mergeFarmRecords() {
    if (!mergeSourceIds.length || !mergeTargetId) return;
    setFarmActionBusy(true);
    try {
      await mergeSuppliers(mergeSourceIds, mergeTargetId);
      push(`${mergeSourceIds.length} farm record${mergeSourceIds.length === 1 ? '' : 's'} merged. Historical orders and inventory records were preserved.`);
      setMergeCandidates(null);
      setMergeSourceIds([]);
      setMergeTargetId('');
    } catch (error) {
      push(userFacingMessage(error, 'Could not merge these farms.'), 'bad');
    } finally {
      setFarmActionBusy(false);
    }
  }

  async function removeFarmRecord() {
    if (!archiveFarm) return;
    setFarmActionBusy(true);
    try {
      await archiveSupplier(archiveFarm.id);
      push(`${archiveFarm.name} was removed from the active platform. Historical records were preserved.`);
      setArchiveFarm(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not remove this farm.'), 'bad');
    } finally {
      setFarmActionBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setCountry = async (countryCode: string) => {
    setForm((current) => ({
      ...current, countryCode, countryName: countries.find((item) => item.code === countryCode)?.name ?? '',
      regionCode: '', regionName: '', districtCode: '', districtName: '',
    }));
    setRegions([]);
    setDistricts([]);
    if (!countryCode) return;
    try {
      setRegions(await fetchAdmin<LocationOption[]>(`/locations/countries/${encodeURIComponent(countryCode)}/regions`));
    } catch (error) {
      push(userFacingMessage(error, 'Could not load regions.'), 'bad');
    }
  };
  const setRegion = async (regionCode: string) => {
    setForm((current) => ({
      ...current, regionCode, regionName: regions.find((item) => item.code === regionCode)?.name ?? '',
      districtCode: '', districtName: '',
    }));
    setDistricts([]);
    if (!regionCode || !form.countryCode) return;
    try {
      setDistricts(await fetchAdmin<LocationOption[]>(`/locations/countries/${encodeURIComponent(form.countryCode)}/regions/${encodeURIComponent(regionCode)}/districts`));
    } catch (error) {
      push(userFacingMessage(error, 'Could not load districts.'), 'bad');
    }
  };
  const setDistrict = (districtName: string) => {
    setForm((current) => ({ ...current, districtCode: districtName, districtName }));
  };

  return (
    <>
      <PageHeader
        title="Farms"
        subtitle="The farms that supply Saplaya. Customers never see farm names. They see one Saplaya shop."
        actions={canManage ? <Button icon={<Plus size={20} />} onClick={() => setAdding(true)}>Add a farm</Button> : undefined}
      />

      <div className="mb-6 inline-flex rounded-full bg-white p-1.5 shadow-soft ring-1 ring-line" role="tablist">
        {([['farms', `Farms (${farms.length})`], ['applications', 'Applications']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn('relative rounded-full px-4 py-2.5 text-[15px] font-bold transition sm:px-5', tab === id ? 'text-white' : 'text-ink-soft')}>
            {tab === id && <motion.span layoutId="farm-tab" className="absolute inset-0 rounded-full bg-leaf" transition={{ type: 'spring', damping: 26, stiffness: 340 }} />}
            <span className="relative flex items-center gap-2">
              {label}
              {id === 'applications' && newApps > 0 && <span className="rounded-full bg-sun px-2 text-sm font-extrabold text-ink">{newApps}</span>}
            </span>
          </button>
        ))}
      </div>

      {tab === 'farms' && duplicateGroups.length > 0 && (
        <section className="mb-6 rounded-3xl border border-amber-300 bg-amber-50 p-4 sm:p-5" aria-labelledby="duplicate-farms-title">
          <h2 id="duplicate-farms-title" className="font-display text-xl font-extrabold">Possible duplicate farms</h2>
          <p className="mt-1 text-sm text-ink-soft">These names and regions match. Review their contacts and records before merging; matching names do not guarantee they are the same farm.</p>
          <ul className="mt-3 space-y-3">
            {duplicateGroups.map((group) => (
              <li key={group[0].id} className="min-w-0 rounded-2xl bg-white p-3">
                <p className="break-words font-bold">{group[0].name} · {group[0].region}</p>
                <ul className="mt-2 space-y-1 break-words text-sm text-ink-soft">
                  {group.map((farm) => (
                    <li key={farm.id}>
                      <a href={`#farm-${farm.id}`} className="font-semibold text-leaf-deep underline">{farm.contactName || 'View farm'}</a>
                      {' · '}{farm.contactEmail || 'No email'} · {FARM_STATUS[farm.status].label}
                    </li>
                  ))}
                </ul>
                {canManageRecords && group.filter((farm) => farm.status === 'active').length > 1 && (
                  <Button
                    size="sm"
                    variant="soft"
                    icon={<GitMerge size={16} />}
                    onClick={() => {
                      const candidates = group.filter((farm) => farm.status === 'active');
                      setMergeCandidates(candidates);
                      setMergeTargetId(candidates[0].id);
                      setMergeSourceIds(candidates.slice(1).map((farm) => farm.id));
                    }}
                  >
                    Review duplicates
                  </Button>
                )}
                {group.some((farm) => farm.status !== 'active') && (
                  <p className="mt-2 text-sm text-ink-mute">Only active farms can be merged; paused or waiting farms must first be made active.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === 'farms' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {farms.map((s, i) => {
            const st = stats.get(s.id)!;
            const meta = FARM_STATUS[s.status];
            return (
              <motion.article id={`farm-${s.id}`} key={s.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}               transition={{ delay: Math.min(i, 8) * 0.05 }} className="min-w-0 rounded-[1.75rem] border border-line bg-white p-4 shadow-soft sm:p-5">
                              <div className="flex items-start gap-3 sm:gap-4">
                                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-leaf-soft text-leaf-deep sm:h-16 sm:w-16 sm:rounded-3xl"><Sprout aria-hidden className="h-6 w-6 sm:h-8 sm:w-8" /></span>
                  <div className="min-w-0 flex-1">
                                  <h3 className="break-words font-display text-lg font-extrabold leading-snug sm:text-xl">{s.name}</h3>
                                  <p className="flex items-start gap-1.5 text-sm text-ink-mute sm:text-base"><MapPin size={15} className="mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{supplierLocation(s)}</span></p>
                  </div>
                                <span className={cn('shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold sm:px-3 sm:text-sm', meta.cls)}>{meta.label}</span>
                </div>
                              <dl className="mt-4 grid grid-cols-3 gap-2 text-center sm:gap-3">
                                <div className="min-w-0 rounded-2xl bg-milk px-1.5 py-2.5 sm:p-3"><dd className="font-display text-lg font-extrabold sm:text-xl">{st.products}</dd><dt className="text-xs font-semibold text-ink-mute">Products</dt></div>
                                <div className="min-w-0 rounded-2xl bg-milk px-1.5 py-2.5 sm:p-3"><dd className="font-display text-lg font-extrabold sm:text-xl">{st.open}</dd><dt className="text-xs font-semibold text-ink-mute">Open orders</dt></div>
                                <div className="min-w-0 rounded-2xl bg-milk px-1.5 py-2.5 sm:p-3"><dd className="break-words font-display text-[13px] font-extrabold leading-7 tabular-nums sm:text-base">{formatPrice(st.sales)}</dd><dt className="text-xs font-semibold text-ink-mute">Sales, 14 days</dt></div>
                </dl>
                              <div className="mt-4 min-w-0 space-y-1 text-[15px] text-ink-soft">
                                <p className="break-words font-semibold text-ink">{s.contactName}</p>
                                <p className="flex items-center gap-2"><Phone size={15} className="shrink-0" /> {s.contactPhone}</p>
                                <p className="flex items-center gap-2"><Mail size={15} className="shrink-0" /> <span className="min-w-0 break-all">{s.contactEmail}</span></p>
                </div>
                {canManage && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                                  <p className="mb-1 basis-full text-sm text-ink-mute">
                      GPS: {s.latitude === null || s.longitude === null ? 'Not configured — products remain visible but are not location-prioritized' : `${s.latitude.toFixed(5)}, ${s.longitude.toFixed(5)}`}
                    </p>
                    <Button
                      size="sm"
                      variant="soft"
                      icon={<MapPin size={16} />}
                      onClick={() => {
                        setAreaForm({
                          countryCode: s.countryCode ?? '',
                          countryName: s.countryName ?? '',
                          regionCode: s.regionCode ?? '',
                          regionName: s.regionName ?? s.region,
                          districtCode: s.districtCode ?? '',
                          districtName: s.districtName ?? '',
                        });
                        setAreaEditing(s);
                      }}
                    >
                      Edit operation area
                    </Button>
                    <Button
                      size="sm"
                      variant="soft"
                      icon={<MapPin size={16} />}
                      onClick={() => {
                        setCoordinates({
                          latitude: s.latitude === null ? '' : String(s.latitude),
                          longitude: s.longitude === null ? '' : String(s.longitude),
                        });
                        setLocationEditing(s);
                      }}
                    >
                      Set farm GPS
                    </Button>
                    {canManageRecords && s.status === 'active' && farms.some((target) => target.id !== s.id && target.status === 'active') && (
                      <Button
                        size="sm"
                        variant="soft"
                        icon={<GitMerge size={16} />}
                        onClick={() => {
                          setMergeCandidates([s]);
                          setMergeSourceIds([s.id]);
                          setMergeTargetId('');
                        }}
                      >
                        Merge farm
                      </Button>
                    )}
                    {canManageRecords && (
                      <Button size="sm" variant="danger" icon={<RemoveIcon size={16} />} onClick={() => setArchiveFarm(s)}>
                        Remove farm
                      </Button>
                    )}
                    <Button size="sm" variant={s.status === 'suspended' ? 'soft' : 'danger'} icon={s.status === 'suspended' ? <Play size={16} /> : <Pause size={16} />} onClick={() => setToggle(s)}>
                      {s.status === 'suspended' ? 'Let this farm sell again' : 'Pause this farm'}
                    </Button>
                  </div>
                )}
              </motion.article>
            );
          })}
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState icon={<Sprout size={36} />} title="No applications yet" hint="When a farm fills in the Become a supplier form on the website, it shows up here." />
      ) : (
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {sorted.map((a) => (
              <motion.li key={a.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}               className={cn('rounded-3xl border bg-white p-4 shadow-soft sm:p-5', a.status === 'new' ? 'border-sun-deep/50' : 'border-line')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1 basis-64">
                                  <h3 className="break-words font-display text-lg font-extrabold sm:text-xl">{a.farmName}</h3>
                                  <p className="break-words text-ink-soft">{a.contactName} · {applicationLocation(a)} · {a.farmSize}</p>
                                  <p className="mt-1 break-words text-ink-soft">Grows: <b className="text-ink">{a.produce}</b></p>
                                  <p className="mt-1 break-all text-sm text-ink-mute">{a.phone} · {a.email} · applied {timeAgo(a.at)}</p>
                  </div>
                  {a.status === 'new' ? (
                    canManage && (
                                    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                        <Button variant="danger" size="sm" icon={<X size={17} />} onClick={() => { void decideApplication(a.id, 'rejected', a.farmName, a.email); }}>Decline</Button>
                        <Button size="sm" icon={<Check size={17} />} onClick={() => { void decideApplication(a.id, 'approved', a.farmName, a.email); }}>Approve</Button>
                      </div>
                    )
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('rounded-full px-3 py-1 text-sm font-bold', a.status === 'approved' ? 'bg-leaf-soft text-leaf-deep' : 'bg-[#FFEBEE] text-[#B71C1C]')}>{a.status === 'approved' ? 'Approved' : 'Declined'}</span>
                      {a.status === 'rejected' && canDeleteApplication && (
                        <Button variant="danger" size="sm" icon={<RemoveIcon size={16} />} onClick={() => setDeletingApplication(a)}>Delete</Button>
                      )}
                    </div>
                  )}
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add a farm">
        <div className="space-y-4">
          <p className="text-ink-soft">We create the farm and email the owner a link to set up their sign-in.</p>
          <Field label="Farm name" error={errors.name}><Input value={form.name} onChange={set('name')} /></Field>
          <Field label="Country" error={errors.countryCode}>
            <Select value={form.countryCode} onChange={(event) => setCountry(event.target.value)}>
              <option value="">Choose a country</option>
              {countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
            </Select>
          </Field>
          <Field label="Region / state" error={errors.regionName}>
            {regions.length > 0
              ? <Select value={form.regionCode} onChange={(event) => setRegion(event.target.value)}>
                <option value="">Choose a region or state</option>
                {regions.map((region) => <option key={region.code} value={region.code}>{region.name}</option>)}
              </Select>
              : <Input value={form.regionName} onChange={(event) => setForm((current) => ({ ...current, regionCode: '', regionName: event.target.value, districtCode: '', districtName: '' }))} placeholder="Enter region or state" autoComplete="address-level1" />}
          </Field>
          <Field label="District / city (optional)" error={errors.districtName}>
            {districts.length > 0
              ? <Select value={form.districtCode} onChange={(event) => setDistrict(event.target.value)}>
                <option value="">Entire region / state</option>
                {districts.map((district, index) => <option key={`${district.code}-${index}`} value={district.name}>{district.name}</option>)}
              </Select>
              : <Input value={form.districtName} onChange={(event) => setDistrict(event.target.value)} placeholder="Enter district or city" />}
          </Field>
          <Field label="Owner's name" error={errors.contactName}><Input value={form.contactName} onChange={set('contactName')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner's email" error={errors.contactEmail}><Input type="email" value={form.contactEmail} onChange={set('contactEmail')} /></Field>
            <Field label="Owner's phone" error={errors.contactPhone}><Input value={form.contactPhone} onChange={set('contactPhone')} inputMode="tel" /></Field>
          </div>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button onClick={() => { void saveFarm(); }}>Add farm</Button></div>
        </div>
      </Modal>

      <Modal open={!!areaEditing} onClose={() => setAreaEditing(null)} title={`Farm operation area${areaEditing ? ` · ${areaEditing.name}` : ''}`}>
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">Set a verified country and region so scoped team members can see only the operations assigned to their area.</p>
          <Field label="Country">
            <Select value={areaForm.countryCode} onChange={(event) => {
              const countryCode = event.target.value;
              setAreaForm((current) => ({
                ...current,
                countryCode,
                countryName: countries.find((country) => country.code === countryCode)?.name ?? '',
                regionCode: '',
                regionName: '',
                districtCode: '',
                districtName: '',
              }));
            }}>
              <option value="">Choose a country</option>
              {countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
            </Select>
          </Field>
          <Field label="Region / state">
            {areaRegions.length > 0
              ? <Select value={areaForm.regionCode} onChange={(event) => {
                const regionCode = event.target.value;
                setAreaForm((current) => ({
                  ...current,
                  regionCode,
                  regionName: areaRegions.find((region) => region.code === regionCode)?.name ?? '',
                  districtCode: '',
                  districtName: '',
                }));
              }}>
                <option value="">Choose a region or state</option>
                {areaRegions.map((region) => <option key={region.code} value={region.code}>{region.name}</option>)}
              </Select>
              : <Input value={areaForm.regionName} onChange={(event) => setAreaForm((current) => ({
                ...current,
                regionCode: '',
                regionName: event.target.value,
                districtCode: '',
                districtName: '',
              }))} placeholder="Enter region or state" />}
          </Field>
          <Field label="District / city (optional)">
            {areaDistricts.length > 0
              ? <Select value={areaForm.districtCode} onChange={(event) => {
                const district = areaDistricts.find((entry) => entry.code === event.target.value);
                setAreaForm((current) => ({
                  ...current,
                  districtCode: district?.code ?? '',
                  districtName: district?.name ?? '',
                }));
              }}>
                <option value="">Entire region / state</option>
                {areaDistricts.map((district) => <option key={district.code} value={district.code}>{district.name}</option>)}
              </Select>
              : <Input value={areaForm.districtName} onChange={(event) => setAreaForm((current) => ({
                ...current,
                districtCode: event.target.value,
                districtName: event.target.value,
              }))} placeholder="Enter district or city" />}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAreaEditing(null)}>Cancel</Button>
            <Button onClick={() => { void saveArea(); }}>Save operation area</Button>
          </div>
        </div>
      </Modal>

      <Modal open={!!locationEditing} onClose={() => setLocationEditing(null)} title={`Farm GPS${locationEditing ? ` · ${locationEditing.name}` : ''}`}>
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">Enter the farm’s verified decimal coordinates. The customer app uses them for nearest-farm matching and delivery distance; farm identity remains private.</p>
          <Field label="Latitude"><Input type="number" step="any" value={coordinates.latitude} onChange={(event) => setCoordinates((current) => ({ ...current, latitude: event.target.value }))} placeholder="Enter latitude" /></Field>
          <Field label="Longitude"><Input type="number" step="any" value={coordinates.longitude} onChange={(event) => setCoordinates((current) => ({ ...current, longitude: event.target.value }))} placeholder="Enter longitude" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setLocationEditing(null)}>Cancel</Button>
            <Button onClick={() => { void saveCoordinates(); }}>Save GPS</Button>
          </div>
        </div>
      </Modal>

      <Modal open={!!toggle} onClose={() => setToggle(null)} title={toggle?.status === 'suspended' ? 'Let this farm sell again?' : 'Pause this farm?'}>
        {toggle && (
          <div className="space-y-4">
            <p className="text-lg text-ink-soft">
              {toggle.status === 'suspended'
                ? <><b className="text-ink">{toggle.name}</b> can sign in again and its products return to the shop.</>
                : <>Its products disappear from the shop and nobody at <b className="text-ink">{toggle.name}</b> can sign in. Existing orders are not cancelled.</>}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setToggle(null)}>Not now</Button>
              <Button variant={toggle.status === 'suspended' ? 'primary' : 'danger'} onClick={() => { void toggleSupplier(); }}>
                {toggle.status === 'suspended' ? 'Yes, let them sell' : 'Yes, pause'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={!!deletingApplication} onClose={() => { if (!deleting) setDeletingApplication(null); }} title="Delete declined application?">
        {deletingApplication && (
          <div className="space-y-4">
            <p className="text-ink-soft">Permanently delete the declined application for <b className="text-ink">{deletingApplication.farmName}</b>? This cannot be undone.</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={deleting} onClick={() => setDeletingApplication(null)}>Cancel</Button>
              <Button variant="danger" disabled={deleting} onClick={() => { void removeApplication(); }}>{deleting ? 'Deleting…' : 'Delete application'}</Button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={mergeCandidates !== null} onClose={() => { if (!farmActionBusy) setMergeCandidates(null); }} title="Review and merge farms">
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            Review the farms carefully. Active stock moves to the farm you keep; historical orders, products and inventory movements remain attached to the original farms. Complete or cancel all source farms&apos; open orders first. All selected farms merge together or none do.
          </p>
          <Field label="Keep this farm">
            <Select value={mergeTargetId} disabled={farmActionBusy} onChange={(event) => {
              const targetId = event.target.value;
              setMergeSourceIds((ids) => mergeSourceIdsForTarget(mergeCandidates ?? [], ids, mergeTargetId, targetId));
              setMergeTargetId(targetId);
            }}>
              <option value="">Choose an active farm</option>
              {(mergeCandidates && mergeCandidates.length > 1 ? mergeCandidates : farms)
                .filter((target) => target.status === 'active' && (mergeCandidates?.length !== 1 || target.id !== mergeCandidates[0].id))
                .map((target) => (
                <option key={target.id} value={target.id}>{target.name} · {supplierLocation(target)} · {target.contactName || target.contactEmail || target.id}</option>
              ))}
            </Select>
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-ink">Merge these farms into the farm above</legend>
            {mergeCandidates?.filter((farm) => farm.id !== mergeTargetId).map((farm) => (
              <label key={farm.id} className="flex items-start gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={mergeSourceIds.includes(farm.id)}
                  disabled={farmActionBusy}
                  onChange={(event) => setMergeSourceIds((ids) => event.target.checked
                    ? [...ids, farm.id]
                    : ids.filter((id) => id !== farm.id))}
                />
                <span>{farm.name} · {supplierLocation(farm)} · {farm.contactName || 'No contact'} · {farm.contactEmail || 'No email'}</span>
              </label>
            ))}
          </fieldset>
          <p className="text-sm text-ink-soft">Only the farm you keep remains in the Farms list. All selected source farms disappear from that list after a successful merge; their history is retained.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={farmActionBusy} onClick={() => setMergeCandidates(null)}>Cancel</Button>
            <Button icon={<GitMerge size={17} />} disabled={!mergeTargetId || !mergeSourceIds.length || farmActionBusy} onClick={() => { void mergeFarmRecords(); }}>
              {farmActionBusy ? 'Merging…' : `Merge ${mergeSourceIds.length} farm${mergeSourceIds.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal open={archiveFarm !== null} onClose={() => { if (!farmActionBusy) setArchiveFarm(null); }} title="Remove farm">
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            {archiveFarm?.name} will be paused and its active products removed from the shop. Historical orders and inventory records are retained. Complete or cancel open orders first.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={farmActionBusy} onClick={() => setArchiveFarm(null)}>Cancel</Button>
            <Button variant="danger" icon={<RemoveIcon size={17} />} disabled={farmActionBusy} onClick={() => { void removeFarmRecord(); }}>
              {farmActionBusy ? 'Removing…' : 'Remove farm'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export default function FarmsPage() {
  return (
    <Guarded perm="suppliers.view_all">
      <Farms />
    </Guarded>
  );
}
