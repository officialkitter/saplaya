'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { Plus, Save } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useCallback, useEffect, useState } from 'react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Fields';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { useGlobalMarket } from '@/lib/global-market';
import { can } from '@/lib/roles';
import { fetchAdmin } from '@/lib/supabase';
import { useMe, useToast } from '@/lib/store';

type LocationOption = { code: string; name: string };

type Scope = {
  id?: string;
  country_code: string;
  country_name: string;
  region_code: string;
  region_name: string;
  district_code: string | null;
  district_name: string | null;
};
type ManagedMember = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  role_label: string;
  status: 'active' | 'invited' | 'suspended';
  commission_eligible?: boolean;
  phone: string | null;
  age: number | null;
  job_title: string | null;
  job_description?: string | null;
  bio: string | null;
  avatar_url: string | null;
  operation_scope_mode: 'global' | 'restricted';
  operation_scopes: Scope[];
};
type CommissionPolicy = {
  margin_pool_pct: number;
  incentive_budget_pct: number;
  bonus_rate_pct: number;
  period: 'weekly';
  tiers: { id?: string; target_sales_tzs: number; commission_rate_pct: number }[];
};
type CommissionMember = {
  team_member_id: string;
  full_name: string;
  email: string;
  delivered_supplier_orders: number;
  sales_value_tzs: number;
  margin_pool_tzs: number;
  target_sales_tzs: number | null;
  commission_rate_pct: number;
  commission_tzs: number;
  bonus_tzs: number;
  total_tzs: number;
};
type CommissionSummary = {
  period: { start: string; end: string };
  tiers: CommissionPolicy['tiers'];
  members: CommissionMember[];
};
type AssignableOrder = {
  id: string;
  code: string;
  supplier_id: string;
  supplier_name: string;
  country_code: string;
  country_name: string;
  region_code: string;
  region_name: string;
  district_code: string;
  district_name: string;
  status: string;
  team_member_id: string | null;
  team_member_name: string | null;
};

function scopeFromMember(member: ManagedMember): Scope[] {
  return member.operation_scopes.map((scope) => ({ ...scope }));
}

function Management() {
  const { formatPrice } = useGlobalMarket();
  const me = useMe();
  const push = useToast((state) => state.push);
  const canManage = can(me?.role, 'management.manage', me?.permissions);
  const canView = can(me?.role, 'management.view', me?.permissions);
  const [policy, setPolicy] = useState<CommissionPolicy | null>(null);
  const [summary, setSummary] = useState<CommissionSummary | null>(null);
  const [members, setMembers] = useState<ManagedMember[]>([]);
  const [orders, setOrders] = useState<AssignableOrder[]>([]);
  const [countries, setCountries] = useState<LocationOption[]>([]);
  const [regions, setRegions] = useState<LocationOption[]>([]);
  const [districts, setDistricts] = useState<LocationOption[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [draftProfile, setDraftProfile] = useState({
    phone: '',
    age: '',
    job_title: '',
    job_description: '',
    bio: '',
    operation_scope_mode: 'restricted' as 'global' | 'restricted',
  });
  const [draftScopes, setDraftScopes] = useState<Scope[]>([]);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [savingMember, setSavingMember] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [summaryRange, setSummaryRange] = useState<'week' | 'fortnight' | 'month'>('week');
  const [assignFilter, setAssignFilter] = useState<{ mode: 'farm' | 'area'; farmId: string; area: string }>({ mode: 'area', farmId: 'all', area: 'all' });
  const [memberQuery, setMemberQuery] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | 'active' | 'invited' | 'suspended'>('all');
  const [newScope, setNewScope] = useState({ country_code: '', region_code: '', region_name: '', district_code: '', district_name: '' });
  const [policyForm, setPolicyForm] = useState<CommissionPolicy>({
    margin_pool_pct: 10,
    incentive_budget_pct: 1,
    bonus_rate_pct: 0.1,
    period: 'weekly',
    tiers: [],
  });

  const selectedMember = members.find((member) => member.id === selectedMemberId) ?? null;
  const selectedCountry = countries.find((country) => country.code === newScope.country_code);
  const selectedRegion = regions.find((region) => region.code === newScope.region_code);

  useEffect(() => {
    let active = true;
    void fetchAdmin<LocationOption[]>('/locations/countries')
      .then((options) => { if (active) setCountries(options); })
      .catch((error: unknown) => push(userFacingMessage(error, 'Could not load countries.'), 'bad'));
    return () => { active = false; };
  }, [push]);

  useEffect(() => {
    let active = true;
    setRegions([]);
    setDistricts([]);
    if (!newScope.country_code) return () => { active = false; };
    void fetchAdmin<LocationOption[]>(`/locations/countries/${encodeURIComponent(newScope.country_code)}/regions`)
      .then((options) => { if (active) setRegions(options); })
      .catch((error: unknown) => push(userFacingMessage(error, 'Could not load regions.'), 'bad'));
    return () => { active = false; };
  }, [newScope.country_code, push]);

  useEffect(() => {
    let active = true;
    setDistricts([]);
    if (!newScope.country_code || !newScope.region_code) return () => { active = false; };
    void fetchAdmin<LocationOption[]>(`/locations/countries/${encodeURIComponent(newScope.country_code)}/regions/${encodeURIComponent(newScope.region_code)}/districts`)
      .then((options) => { if (active) setDistricts(options); })
      .catch((error: unknown) => push(userFacingMessage(error, 'Could not load districts.'), 'bad'));
    return () => { active = false; };
  }, [newScope.country_code, newScope.region_code, push]);

  const reload = useCallback(async () => {
    if (!canView) return;
    const [nextPolicy, nextSummary] = await Promise.all([
      fetchAdmin<CommissionPolicy>('/admin/management/commission-policy'),
      fetchAdmin<CommissionSummary>(`/admin/management/commission-summary?range=${summaryRange}`),
    ]);
    setPolicy(nextPolicy);
    setPolicyForm({
      ...nextPolicy,
      tiers: nextPolicy.tiers.map((tier) => ({
        ...tier,
        target_sales_tzs: Number(tier.target_sales_tzs),
        commission_rate_pct: Number(tier.commission_rate_pct),
      })),
    });
    setSummary(nextSummary);
    if (canManage) {
      const [nextMembers, nextOrders] = await Promise.all([
        fetchAdmin<ManagedMember[]>('/admin/management/members'),
        fetchAdmin<AssignableOrder[]>('/admin/management/assignable-orders'),
      ]);
      setMembers(nextMembers);
      setOrders(nextOrders);
      setSelectedMemberId((current) => current || nextMembers[0]?.id || '');
    }
  }, [canManage, canView, summaryRange]);

  useEffect(() => {
    void reload().catch((error: unknown) => {
      push(userFacingMessage(error, 'Could not load management information.'), 'bad');
    });
  }, [reload, push]);

  useEffect(() => {
    if (!selectedMember) return;
    setDraftProfile({
      phone: selectedMember.phone ?? '',
      age: selectedMember.age?.toString() ?? '',
      job_title: selectedMember.job_title ?? '',
      job_description: selectedMember.job_description ?? '',
      bio: selectedMember.bio ?? '',
      operation_scope_mode: selectedMember.operation_scope_mode,
    });
    setDraftScopes(scopeFromMember(selectedMember));
  }, [selectedMember]);

  function addScope() {
    if (!selectedCountry || !newScope.region_code) {
      push('Choose a country and region first.', 'bad');
      return;
    }
    const selectedCity = districts.find((city) => city.code === newScope.district_code);
    const scope: Scope = {
      country_code: selectedCountry.code,
      country_name: selectedCountry.name,
      region_code: newScope.region_code,
      region_name: selectedRegion?.name ?? newScope.region_name.trim(),
      district_code: newScope.district_name.trim() ? (selectedCity?.code ?? newScope.district_code.trim()) : null,
      district_name: newScope.district_name.trim() || null,
    };
    if (draftScopes.some((entry) => (
      entry.country_code === scope.country_code
      && entry.region_code === scope.region_code
      && entry.district_code === scope.district_code
    ))) {
      push('That operation area is already on the list.', 'info');
      return;
    }
    setDraftScopes((current) => [...current, scope]);
    setNewScope((current) => ({ ...current, district_code: '', district_name: '' }));
  }

  async function saveMember() {
    if (!selectedMember) return;
    const age = draftProfile.age.trim() ? Number(draftProfile.age) : null;
    if (age !== null && (!Number.isInteger(age) || age < 16 || age > 120)) {
      push('Age must be between 16 and 120, or left blank.', 'bad');
      return;
    }
    if (draftProfile.operation_scope_mode === 'restricted' && !draftScopes.length) {
      push('Add at least one operation area for a restricted account.', 'bad');
      return;
    }
    setSavingMember(true);
    try {
      await fetchAdmin(`/admin/management/members/${encodeURIComponent(selectedMember.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...draftProfile,
          age,
          phone: draftProfile.phone.trim() || null,
          job_title: draftProfile.job_title.trim() || null,
          job_description: draftProfile.job_description.trim() || null,
          bio: draftProfile.bio.trim() || null,
          operation_scopes: draftProfile.operation_scope_mode === 'restricted' ? draftScopes : [],
        }),
      });
      push(`${selectedMember.full_name}’s profile and operation access were saved.`);
      await reload();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save this team member.'), 'bad');
    } finally {
      setSavingMember(false);
    }
  }

  async function savePolicy() {
    setSavingPolicy(true);
    try {
      await fetchAdmin('/admin/management/commission-policy', {
        method: 'PUT',
        body: JSON.stringify(policyForm),
      });
      push('Weekly commission targets and rates were saved.');
      await reload();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the commission policy.'), 'bad');
    } finally {
      setSavingPolicy(false);
    }
  }

  async function assignOrder(order: AssignableOrder, teamMemberId: string) {
    setBusyOrderId(order.id);
    try {
      await fetchAdmin(`/admin/management/supplier-orders/${encodeURIComponent(order.id)}/assign`, {
        method: 'POST',
        body: JSON.stringify({ team_member_id: teamMemberId || null }),
      });
      push(teamMemberId ? `${order.code} was assigned.` : `${order.code} is unassigned.`);
      await reload();
    } catch (error) {
      push(userFacingMessage(error, 'Could not assign this order.'), 'bad');
    } finally {
      setBusyOrderId(null);
    }
  }

  if (!me) return null;
  const showManagement = canManage;

  const farmOptions = [...new Map(orders.map((order) => [order.supplier_id, order.supplier_name])).entries()]
    .sort((left, right) => left[1].localeCompare(right[1]));
  const areaOptions = (() => {
    const map = new Map<string, string>();
    orders.forEach((order) => {
      if (!order.country_code || !order.region_code) return;
      map.set(`${order.country_code}|${order.region_code}`, [order.country_name, order.region_name].filter(Boolean).join(' · '));
      if (order.district_code) {
        map.set(`${order.country_code}|${order.region_code}|${order.district_code}`, [order.country_name, order.region_name, order.district_name].filter(Boolean).join(' · '));
      }
    });
    return [...map.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  })();
  const visibleOrders = orders.filter((order) => {
    if (assignFilter.mode === 'farm') {
      return assignFilter.farmId === 'all' || order.supplier_id === assignFilter.farmId;
    }
    if (assignFilter.area === 'all') return true;
    const [country, region, district] = assignFilter.area.split('|');
    return order.country_code === country && order.region_code === region && (!district || order.district_code === district);
  });

  return (
    <>
      <PageHeader title="Management" subtitle="Employee activity, commission bundles, order ownership and regional access." />
      {showManagement && (
        <div className="space-y-6">
          <Panel title="Weekly commission policy" subtitle="Rates apply to the 10% sales margin pool, not directly to gross sales. Commission and bonus together cannot exceed the configured budget.">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Sales margin pool (%)"><Input type="number" min={0} max={100} step={0.1} value={policyForm.margin_pool_pct} onChange={(event) => setPolicyForm((current) => ({ ...current, margin_pool_pct: Number(event.target.value) }))} /></Field>
              <Field label="Incentive budget (% of pool)"><Input type="number" min={0} max={1} step={0.1} value={policyForm.incentive_budget_pct} onChange={(event) => setPolicyForm((current) => ({ ...current, incentive_budget_pct: Number(event.target.value) }))} /></Field>
              <Field label="Bonus rate (% of pool)"><Input type="number" min={0} max={1} step={0.1} value={policyForm.bonus_rate_pct} onChange={(event) => setPolicyForm((current) => ({ ...current, bonus_rate_pct: Number(event.target.value) }))} /></Field>
            </div>
            <div className="mt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold">Delivered-sales target bundles</h3>
                  <p className="text-sm text-ink-mute">Weekly, Monday through Sunday UTC. Add targets before commission earnings can activate.</p>
                </div>
                <Button variant="soft" icon={<Plus size={18} />} onClick={() => setPolicyForm((current) => ({
                  ...current,
                  tiers: [...current.tiers, { target_sales_tzs: current.tiers.length ? current.tiers[current.tiers.length - 1].target_sales_tzs + 100_000 : 100_000, commission_rate_pct: current.tiers.length ? Math.min(0.5, current.tiers[current.tiers.length - 1].commission_rate_pct + 0.1) : 0.2 }],
                }))}>Add target tier</Button>
              </div>
              {policyForm.tiers.length === 0 && <p className="rounded-2xl bg-milk p-4 text-ink-soft">No commission targets are active. Add at least one weekly target tier.</p>}
              <div className="space-y-2">
                {policyForm.tiers.map((tier, index) => (
                  <div key={tier.id ?? index} className="grid gap-3 rounded-2xl border border-line p-3 sm:grid-cols-[1fr_1fr_auto]">
                    <Field label={`Tier ${index + 1} · weekly delivered sales target`}>
                      <CurrencyInput min={0} value={tier.target_sales_tzs} onValueChange={(value) => setPolicyForm((current) => ({
                        ...current,
                        tiers: current.tiers.map((item, itemIndex) => itemIndex === index ? { ...item, target_sales_tzs: Number(value) } : item),
                      }))} />
                    </Field>
                    <Field label="Commission rate (% of margin pool)">
                      <Input type="number" min={0.2} max={0.5} step={0.1} value={tier.commission_rate_pct} onChange={(event) => setPolicyForm((current) => ({
                        ...current,
                        tiers: current.tiers.map((item, itemIndex) => itemIndex === index ? { ...item, commission_rate_pct: Number(event.target.value) } : item),
                      }))} />
                    </Field>
                    <Button className="justify-self-end self-end" variant="ghost" aria-label="Remove target tier" onClick={() => setPolicyForm((current) => ({ ...current, tiers: current.tiers.filter((_, itemIndex) => itemIndex !== index) }))}><RemoveIcon size={18} /></Button>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <Button className="w-full sm:w-auto" icon={<Save size={18} />} disabled={savingPolicy} onClick={() => { void savePolicy(); }}>{savingPolicy ? 'Saving…' : 'Save commission policy'}</Button>
            </div>
          </Panel>

          <Panel title="Employee profiles and operation areas" subtitle="Every platform employee is listed here. Country and administrative-region access is enforced by the API on farm and order lists and updates.">
            {members.length === 0 ? <p className="rounded-2xl bg-milk p-4 text-ink-soft">Invite employees from the Team page to manage their profiles here.</p> : (
              <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(220px,0.75fr)_1.5fr]">
                <div className="min-w-0 space-y-2">
                  <Input value={memberQuery} placeholder="Search employees…" aria-label="Search employees" onChange={(event) => setMemberQuery(event.target.value)} />
                  <Select value={memberStatusFilter} aria-label="Filter employees by status" onChange={(event) => setMemberStatusFilter(event.target.value as typeof memberStatusFilter)}>
                    <option value="all">Every status</option>
                    <option value="active">Active</option>
                    <option value="invited">Invited</option>
                    <option value="suspended">Paused</option>
                  </Select>
                  <div className="max-h-72 min-w-0 space-y-2 overflow-y-auto overscroll-contain lg:max-h-[28rem]">
                    {members
                      .filter((member) => (memberStatusFilter === 'all' || member.status === memberStatusFilter)
                        && (!memberQuery.trim() || `${member.full_name} ${member.email} ${member.job_title ?? ''} ${member.role_label}`.toLowerCase().includes(memberQuery.trim().toLowerCase())))
                      .map((member) => (
                        <button key={member.id} type="button" onClick={() => setSelectedMemberId(member.id)} aria-pressed={selectedMemberId === member.id} className={`w-full min-w-0 rounded-2xl border p-3 text-left ${selectedMemberId === member.id ? 'border-leaf bg-leaf-soft' : 'border-line hover:bg-milk'}`}>
                          <span className="block break-words font-bold">{member.full_name}</span>
                          <span className="block break-words text-sm text-ink-mute">{member.job_title || member.role_label} · {member.status}</span>
                        </button>
                      ))}
                  </div>
                </div>
                {selectedMember && (
                  <div className="min-w-0 space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Phone (optional)"><Input value={draftProfile.phone} onChange={(event) => setDraftProfile((current) => ({ ...current, phone: event.target.value }))} /></Field>
                      <Field label="Age (optional)"><Input type="number" min={16} max={120} value={draftProfile.age} onChange={(event) => setDraftProfile((current) => ({ ...current, age: event.target.value }))} /></Field>
                      <Field label="Job title"><Input value={draftProfile.job_title} onChange={(event) => setDraftProfile((current) => ({ ...current, job_title: event.target.value }))} /></Field>
                      <Field label="Operation access">
                        <Select value={draftProfile.operation_scope_mode} onChange={(event) => setDraftProfile((current) => ({ ...current, operation_scope_mode: event.target.value as 'global' | 'restricted', ...(event.target.value === 'global' ? {} : {}) }))}>
                          <option value="restricted">Assigned countries and regions only</option>
                          {['platform_owner', 'administrator', 'platform_admin'].includes(me.role) && <option value="global">Global operations</option>}
                        </Select>
                      </Field>
                    </div>
                    <Field label="Job description (shapes their eOffice and daily report)"><textarea value={draftProfile.job_description} onChange={(event) => setDraftProfile((current) => ({ ...current, job_description: event.target.value }))} rows={5} maxLength={4000} placeholder={"One duty per line, for example:\nTake customer orders by phone and WhatsApp\nPrepare quotations\nFollow up unpaid orders"} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-ink outline-none focus:border-leaf" /></Field>
                    <Field label="Profile summary"><textarea value={draftProfile.bio} onChange={(event) => setDraftProfile((current) => ({ ...current, bio: event.target.value }))} rows={2} maxLength={1000} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-ink outline-none focus:border-leaf" /></Field>
                    {draftProfile.operation_scope_mode === 'restricted' && (
                      <div className="space-y-3 rounded-2xl bg-milk p-3 sm:p-4">
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Field label="Country">
                            <Select value={newScope.country_code} onChange={(event) => setNewScope({ country_code: event.target.value, region_code: '', region_name: '', district_code: '', district_name: '' })}>
                              <option value="">Choose country</option>
                              {countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
                            </Select>
                          </Field>
                          <Field label="Region / state">
                            {regions.length ? (
                              <Select value={newScope.region_code} onChange={(event) => {
                                const region = regions.find((entry) => entry.code === event.target.value);
                                setNewScope((current) => ({ ...current, region_code: event.target.value, region_name: region?.name ?? '', district_code: '', district_name: '' }));
                              }} disabled={!newScope.country_code}>
                                <option value="">Choose region/state</option>
                                {regions.map((region) => <option key={region.code} value={region.code}>{region.name}</option>)}
                              </Select>
                            ) : (
                              <Input value={newScope.region_name} placeholder="Enter region or state" disabled={!newScope.country_code} onChange={(event) => setNewScope((current) => ({
                                ...current,
                                region_name: event.target.value,
                                region_code: event.target.value.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-')
                                  || event.target.value.trim().toUpperCase(),
                                district_code: '',
                                district_name: '',
                              }))} />
                            )}
                          </Field>
                          <Field label="District / city (optional)">
                            {districts.length ? (
                              <Select value={newScope.district_code} onChange={(event) => {
                                const city = districts.find((entry) => entry.code === event.target.value);
                                setNewScope((current) => ({ ...current, district_code: event.target.value, district_name: city?.name ?? '' }));
                              }} disabled={!newScope.region_code}>
                                <option value="">Entire region/state</option>
                                {districts.map((district) => <option key={district.code} value={district.code}>{district.name}</option>)}
                              </Select>
                            ) : (
                              <Input value={newScope.district_name} placeholder="Enter district or city" disabled={!newScope.region_code} onChange={(event) => setNewScope((current) => ({ ...current, district_code: event.target.value, district_name: event.target.value }))} />
                            )}
                          </Field>
                        </div>
                        <Button variant="soft" icon={<Plus size={18} />} disabled={!selectedCountry || !newScope.region_code} onClick={addScope}>Add operation area</Button>
                        <ul className="flex flex-wrap gap-2">
                          {draftScopes.map((scope, index) => (
                            <li key={`${scope.country_code}-${scope.region_code}-${scope.district_code ?? 'all'}-${index}`} className="flex min-w-0 max-w-full items-center gap-1 rounded-full bg-white py-1 pl-3 pr-1 text-sm font-semibold">
                              <span className="min-w-0 break-words">{scope.country_name} · {scope.region_name}{scope.district_name ? ` · ${scope.district_name}` : ' · all districts'}</span>
                              <button type="button" aria-label="Remove operation area" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-milk" onClick={() => setDraftScopes((current) => current.filter((_, itemIndex) => itemIndex !== index))}><RemoveIcon size={15} /></button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="flex justify-end"><Button className="w-full sm:w-auto" icon={<Save size={18} />} disabled={savingMember} onClick={() => { void saveMember(); }}>{savingMember ? 'Saving…' : 'Save employee profile and access'}</Button></div>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Assign orders to sales officers" subtitle="Only delivered orders assigned to an employee count toward that employee’s target. Filter by farm or by operational area.">
            {orders.length === 0 ? <p className="rounded-2xl bg-milk p-4 text-ink-soft">No active or recently delivered supplier orders are available to assign.</p> : (
              <>
                <div className="mb-4 grid gap-3 sm:grid-cols-2">
                  <Field label="Filter orders by">
                    <Select value={assignFilter.mode} onChange={(event) => setAssignFilter((current) => ({ ...current, mode: event.target.value as 'farm' | 'area', farmId: 'all', area: 'all' }))}>
                      <option value="area">Operational area</option>
                      <option value="farm">Farm</option>
                    </Select>
                  </Field>
                  {assignFilter.mode === 'farm' ? (
                    <Field label="Farm">
                      <Select value={assignFilter.farmId} onChange={(event) => setAssignFilter((current) => ({ ...current, farmId: event.target.value }))}>
                        <option value="all">Every farm</option>
                        {farmOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </Select>
                    </Field>
                  ) : (
                    <Field label="Operational area">
                      <Select value={assignFilter.area} onChange={(event) => setAssignFilter((current) => ({ ...current, area: event.target.value }))}>
                        <option value="all">Every operational area</option>
                        {areaOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </Select>
                    </Field>
                  )}
                </div>
                {visibleOrders.length === 0 && <p className="rounded-2xl bg-milk p-4 text-ink-soft">No orders match this filter.</p>}
                <div className="space-y-2">
                  {visibleOrders.map((order) => {
                  const eligible = members.filter((member) => member.status === 'active' && member.commission_eligible !== false && (
                    member.operation_scope_mode === 'global'
                    || member.operation_scopes.some((scope) => scope.country_code === order.country_code
                      && scope.region_code === order.region_code
                      && (scope.district_code === null || scope.district_code === order.district_code))
                  ));
                  return (
                    <div key={order.id} className="grid min-w-0 gap-2 rounded-2xl border border-line p-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,auto)] sm:items-center">
                      <div className="min-w-0">
                        <p className="break-words font-bold">{order.code} · {order.supplier_name}</p>
                        <p className="break-words text-sm text-ink-mute">{[order.country_name, order.region_name, order.district_name].filter(Boolean).join(' · ') || 'Farm location not set'} · {order.status.replace('_', ' ')}</p>
                      </div>
                      <Select value={order.team_member_id ?? ''} disabled={busyOrderId === order.id} onChange={(event) => { void assignOrder(order, event.target.value); }}>
                        <option value="">Unassigned</option>
                        {eligible.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}
                      </Select>
                    </div>
                  );
                })}
                </div>
              </>
            )}
          </Panel>
        </div>
      )}

      <Panel title="Employee performance and commissions" subtitle={summary ? `${new Date(summary.period.start).toLocaleDateString()} – ${new Date(summary.period.end).toLocaleDateString()} (UTC)` : 'Loading performance…'}>
        <div className="mb-4 flex flex-wrap gap-2">
          {([['week', 'This week'], ['fortnight', 'Last 2 weeks'], ['month', 'This month']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={summaryRange === value}
              onClick={() => setSummaryRange(value)}
              className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${summaryRange === value ? 'bg-leaf text-white' : 'bg-milk text-ink-soft hover:bg-leaf-soft'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {summary?.members.length ? (
          <>
          <ul className="space-y-3 md:hidden">
            {summary.members.map((member) => (
              <li key={member.team_member_id} className="rounded-2xl border border-line p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-bold">{member.full_name}</p>
                    <p className="break-all text-sm text-ink-mute">{member.email}</p>
                  </div>
                  <p className="shrink-0 font-extrabold tabular-nums">{formatPrice(member.total_tzs)}</p>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-2xl bg-milk p-3 text-sm">
                  <div className="min-w-0"><dt className="text-xs text-ink-mute">Delivered orders</dt><dd className="font-semibold">{member.delivered_supplier_orders}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-ink-mute">Eligible sales</dt><dd className="font-semibold tabular-nums">{formatPrice(member.sales_value_tzs)}</dd></div>
                  <div className="col-span-2 min-w-0"><dt className="text-xs text-ink-mute">Tier</dt><dd className="break-words font-semibold">{member.target_sales_tzs ? `${formatPrice(member.target_sales_tzs)} · ${member.commission_rate_pct}%` : 'Not reached'}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-ink-mute">Commission</dt><dd className="font-semibold tabular-nums">{formatPrice(member.commission_tzs)}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-ink-mute">Bonus</dt><dd className="font-semibold tabular-nums">{formatPrice(member.bonus_tzs)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left">
              <thead><tr className="border-b border-line text-sm text-ink-mute"><th className="p-3">Employee</th><th className="p-3">Delivered orders</th><th className="p-3">Eligible sales</th><th className="p-3">Tier</th><th className="p-3">Commission</th><th className="p-3">Bonus</th><th className="p-3">Total</th></tr></thead>
              <tbody>{summary.members.map((member) => (
                <tr key={member.team_member_id} className="border-b border-line last:border-0">
                  <td className="p-3"><b>{member.full_name}</b><span className="block text-sm text-ink-mute">{member.email}</span></td>
                  <td className="p-3">{member.delivered_supplier_orders}</td>
                  <td className="p-3">{formatPrice(member.sales_value_tzs)}</td>
                  <td className="p-3">{member.target_sales_tzs ? `${formatPrice(member.target_sales_tzs)} · ${member.commission_rate_pct}%` : 'Not reached'}</td>
                  <td className="p-3">{formatPrice(member.commission_tzs)}</td>
                  <td className="p-3">{formatPrice(member.bonus_tzs)}</td>
                  <td className="p-3 font-extrabold">{formatPrice(member.total_tzs)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          </>
        ) : <p className="rounded-2xl bg-milk p-4 text-ink-soft">No assigned delivered sales have been recorded for this week.</p>}
      </Panel>
      {policy && <p className="text-sm text-ink-mute">Commission is calculated from assigned, delivered supplier orders. The configured bonus activates only after the employee reaches a weekly target.</p>}
    </>
  );
}

export default function ManagementPage() {
  return (
    <Guarded perm="management.view">
      <Management />
    </Guarded>
  );
}
