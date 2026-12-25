'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { motion } from 'framer-motion';
import { Ban, Check, Mail, Minus, Pause, Play, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { OperationScopeEditor, type OperationScopeDraft } from '@/components/admin/OperationScopeEditor';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { cn, initials } from '@/lib/format';
import { can, isFarmRole, PERM_ROWS, roleInfo } from '@/lib/roles';
import { canManageMember } from '@/lib/stats';
import { fetchAdmin } from '@/lib/supabase';
import { useDB, useScope, useToast } from '@/lib/store';
import type { DepartmentScope, MemberStatus, Perm, Role, TeamMember } from '@/lib/types';

const STATUS: Record<MemberStatus, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'bg-leaf-soft text-leaf-deep' },
  invited: { label: 'Invited', cls: 'bg-sun-soft text-[#8A5A00]' },
  suspended: { label: 'Paused', cls: 'bg-[#FFEBEE] text-[#B71C1C]' },
};

type RoleOption = { role_key: Role; name: string; department_id: string; scope: DepartmentScope; permissions: Perm[]; is_builtin: boolean };
type DepartmentOption = { id: string; name: string; description: string; theme_color: string };
type RoleConfigResponse = { roles: RoleOption[]; departments: DepartmentOption[]; can_manage_roles: boolean };

function slug(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

function Team() {
  const { me, farmId, suppliers, team } = useScope();
  const seat = me?.supplierChannel === 'market' ? 'stall' : 'farm';
  const inviteMember = useDB((s) => s.inviteMember);
  const updateMember = useDB((s) => s.updateMember);
  const reinviteMember = useDB((s) => s.reinviteMember);
  const setMemberStatus = useDB((s) => s.setMemberStatus);
  const push = useToast((s) => s.push);

  const [inviting, setInviting] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [pause, setPause] = useState<TeamMember | null>(null);
  const [form, setForm] = useState<{ name: string; email: string; role: Role; supplierId: string; scopeMode: 'global' | 'restricted'; scopes: OperationScopeDraft[] }>({ name: '', email: '', role: 'supplier_staff', supplierId: '', scopeMode: 'global', scopes: [] });
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [editForm, setEditForm] = useState<{ name: string; role: Role; supplierId: string; scopeMode: 'global' | 'restricted'; scopes: OperationScopeDraft[] }>({ name: '', role: 'supplier_staff', supplierId: '', scopeMode: 'global', scopes: [] });
  const [savingMember, setSavingMember] = useState(false);
  const [reinviting, setReinviting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [roleConfig, setRoleConfig] = useState<RoleConfigResponse | null>(null);
  const [configError, setConfigError] = useState('');
  const [departmentForm, setDepartmentForm] = useState({ name: '', description: '', theme_color: '#2E7D32' });
  const [roleForm, setRoleForm] = useState<{ name: string; department_id: string; scope: DepartmentScope; permissions: Perm[] }>({
    name: '', department_id: '', scope: 'platform', permissions: ['dashboard.view'],
  });
  const [savingConfig, setSavingConfig] = useState(false);
  const departmentDashboardPerms: Perm[] = ['finance.view', 'marketing.view', 'stores.view', 'system.view'];
  const dashboardRequired = roleForm.permissions.some((permission) => departmentDashboardPerms.includes(permission));

  const reloadRoleConfig = useCallback(async () => {
    try {
      const result = await fetchAdmin<RoleConfigResponse>('/admin/role-config');
      setRoleConfig(result);
      setConfigError('');
      setRoleForm((current) => ({
        ...current,
        department_id: current.department_id || result.departments[0]?.id || '',
      }));
    } catch (error) {
      setConfigError(userFacingMessage(error, 'Could not load roles and departments.'));
    }
  }, []);

  useEffect(() => {
    void reloadRoleConfig();
  }, [reloadRoleConfig]);

  const groups = useMemo(() => {
    const out: { title: string; members: TeamMember[] }[] = [];
    const platform = team.filter((t) => !t.supplierId);
    if (platform.length) out.push({ title: 'Saplaya team', members: platform });
    suppliers.forEach((s) => {
      const m = team.filter((t) => t.supplierId === s.id);
      if (m.length) out.push({ title: farmId ? `Your ${seat} team` : s.name, members: m });
    });
    return out;
  }, [team, suppliers, farmId, seat]);

  if (!me) return null;
  const canInvite = can(me.role, 'team.manage', me.permissions);
  const options = roleConfig?.roles ?? [];

  function openInvite() {
    if (!options.length) {
      push(configError || 'No role with permissions you can assign is available.', 'bad');
      return;
    }
    const restricted = me?.operationScopeMode === 'restricted';
    setForm({
      name: '',
      email: '',
      role: options[0].role_key,
      supplierId: me?.supplierId ?? suppliers[0]?.id ?? '',
      scopeMode: restricted ? 'restricted' : 'global',
      scopes: restricted ? (me?.operationScopes ?? []).map((scope) => ({ ...scope })) : [],
    });
    setErrors({});
    setInviting(true);
  }

  function openEdit(member: TeamMember) {
    setEditForm({
      name: member.name,
      role: member.role,
      supplierId: member.supplierId ?? '',
      scopeMode: member.operationScopeMode ?? 'global',
      scopes: (member.operationScopes ?? []).map((scope) => ({ ...scope })),
    });
    setEditing(member);
  }

  async function send() {
    if (sendingInvite) return;
    const err: Record<string, string> = {};
    if (form.name.trim().length < 2) err.name = 'Enter their name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) err.email = 'Check the email address.';
    const assignedRole = options.find((option) => option.role_key === form.role);
    if (!assignedRole) {
      setErrors({ role: 'Choose a role you are allowed to assign.' });
      return;
    }
    const farmRole = isFarmRole(form.role, assignedRole.scope);
    if (farmRole && !form.supplierId) err.supplierId = 'Choose a farm.';
    if (!farmRole && form.scopeMode === 'restricted' && !form.scopes.length) err.scopes = 'Add at least one operation area, or grant global access.';
    setErrors(err);
    if (Object.keys(err).length) return;
    setSendingInvite(true);
    try {
      const problem = await inviteMember({
        name: form.name.trim(),
        email: form.email,
        role: form.role,
        supplierId: farmRole ? (me?.supplierId ?? form.supplierId) : null,
        ...(!farmRole ? {
          operationScopeMode: form.scopeMode,
          operationScopes: form.scopeMode === 'restricted' ? form.scopes : [],
        } : {}),
      });
      if (problem) { setErrors({ email: problem }); return; }
      push(`Invitation sent to ${form.email.trim()}. They join as ${assignedRole.name}.`);
      setInviting(false);
    } finally {
      setSendingInvite(false);
    }
  }

  async function saveEdit() {
    if (!editing) return;
    const assignedRole = options.find((option) => option.role_key === editForm.role);
    const farmRole = isFarmRole(editForm.role, assignedRole?.scope ?? editing.roleScope);
    if (editForm.name.trim().length < 2) { push('Enter their name.', 'bad'); return; }
    if (editForm.role !== editing.role && !assignedRole) { push('Choose a role you are allowed to assign.', 'bad'); return; }
    if (farmRole && !editForm.supplierId) { push('Choose which farm this person belongs to.', 'bad'); return; }
    if (!farmRole && editForm.scopeMode === 'restricted' && !editForm.scopes.length) {
      push('Add at least one operation area, or grant global access.', 'bad');
      return;
    }
    const currentScopes = (editing.operationScopes ?? []).map((scope) => ({ ...scope }));
    const scopesChanged = editForm.scopeMode !== (editing.operationScopeMode ?? 'global')
      || JSON.stringify(editForm.scopes) !== JSON.stringify(currentScopes);
    const patch = {
      ...(editForm.name.trim() !== editing.name ? { name: editForm.name.trim() } : {}),
      ...(editForm.role !== editing.role ? { role: editForm.role } : {}),
      ...(farmRole && editForm.supplierId !== (editing.supplierId ?? '') ? { supplierId: editForm.supplierId } : {}),
      ...(!farmRole && scopesChanged ? {
        operationScopeMode: editForm.scopeMode,
        operationScopes: editForm.scopeMode === 'restricted' ? editForm.scopes : [],
      } : {}),
    };
    if (!Object.keys(patch).length) { setEditing(null); return; }
    setSavingMember(true);
    try {
      await updateMember(editing.id, patch);
      push(`${editForm.name.trim()} was updated.`);
      setEditing(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not update this team member.'), 'bad');
    } finally {
      setSavingMember(false);
    }
  }

  async function sendNewLink() {
    if (!editing) return;
    setReinviting(true);
    try {
      const sent = await reinviteMember(editing.id);
      push(sent === 'invitation'
        ? `A fresh invitation was emailed to ${editing.email}.`
        : `A password set-up link was emailed to ${editing.email}.`);
      setEditing(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not send a new sign-in link.'), 'bad');
    } finally {
      setReinviting(false);
    }
  }

  async function createDepartment() {
    const id = slug(departmentForm.name).slice(0, 40);
    if (departmentForm.name.trim().length < 2 || id.length < 2) {
      push('Enter a department name with at least two letters or numbers.', 'bad');
      return;
    }
    setSavingConfig(true);
    try {
      await fetchAdmin('/admin/departments', {
        method: 'POST',
        body: JSON.stringify({ ...departmentForm, id }),
      });
      push(`${departmentForm.name.trim()} department was created.`);
      setDepartmentForm({ name: '', description: '', theme_color: '#2E7D32' });
      await reloadRoleConfig();
    } catch (error) {
      push(userFacingMessage(error, 'Could not create this department.'), 'bad');
    } finally {
      setSavingConfig(false);
    }
  }

  async function createRole() {
    const roleKey = slug(roleForm.name);
    if (roleForm.name.trim().length < 2 || roleKey.length < 2 || !roleForm.department_id || !roleForm.permissions.length) {
      push('Enter a role name, choose a department, and grant at least one permission.', 'bad');
      return;
    }
    setSavingConfig(true);
    try {
      await fetchAdmin('/admin/roles', {
        method: 'POST',
        body: JSON.stringify({ ...roleForm, role_key: roleKey }),
      });
      push(`${roleForm.name.trim()} role was created.`);
      setRoleForm((current) => ({ ...current, name: '', permissions: ['dashboard.view'] }));
      await reloadRoleConfig();
    } catch (error) {
      push(userFacingMessage(error, 'Could not create this role.'), 'bad');
    } finally {
      setSavingConfig(false);
    }
  }

  async function resumeMember(member: TeamMember) {
    try {
      await setMemberStatus(member.id, 'active');
      push(`${member.name} can sign in again.`);
    } catch (error) {
      push(userFacingMessage(error, 'Could not update this team member.'), 'bad');
    }
  }

  async function pauseMember() {
    if (!pause) return;
    try {
      await setMemberStatus(pause.id, 'suspended');
      push(`${pause.name} is paused.`, 'info');
      setPause(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not pause this team member.'), 'bad');
    }
  }

  const set = (k: 'name' | 'email') => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <PageHeader
        title="Team and roles"
        subtitle={farmId ? `Add packers to your ${seat}. Each person only does what their role allows.` : 'Everyone who works with Saplaya, and exactly what each role is allowed to do.'}
        actions={canInvite ? <Button icon={<UserPlus size={20} />} onClick={openInvite}>Invite someone</Button> : undefined}
      />

      <div className="space-y-6">
        {groups.map((g) => (
          <Panel key={g.title} title={g.title}>
            <ul className="divide-y divide-line">
              {g.members.map((m, i) => {
                const info = roleInfo(m.role, m.roleLabel, m.roleScope);
                const st = STATUS[m.status];
                const manage = canManageMember(me, m);
                return (
                  <motion.li
                    key={m.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i, 8) * 0.03, duration: 0.2 }}
                    onClick={manage ? () => openEdit(m) : undefined}
                    className={cn(
                      'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 py-4 first:pt-1 last:pb-1 sm:gap-x-4 md:grid-cols-[auto_minmax(0,1fr)_auto]',
                      manage && 'cursor-pointer rounded-2xl transition hover:bg-milk/60',
                    )}
                    title={manage ? `Manage ${m.name}` : undefined}
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-leaf-soft font-extrabold text-leaf-deep sm:h-12 sm:w-12">{initials(m.name)}</span>
                    <div className="min-w-0">
                      <p className="truncate font-bold">{m.name}{m.id === me.id && <span className="ml-2 text-sm font-semibold text-ink-mute">(you)</span>}</p>
                      <p className="truncate text-sm text-ink-mute" title={m.email}>{m.email}</p>
                    </div>
                    <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 md:col-span-1 md:justify-end">
                      <span className={cn('max-w-full truncate rounded-full px-3 py-1 text-sm font-bold', info.badge)}>{info.label}</span>
                      <span className="max-w-full truncate rounded-full bg-milk px-3 py-1 text-xs font-bold capitalize text-ink-soft">{m.department ?? info.scope}</span>
                      {!m.supplierId && m.operationScopeMode === 'restricted' && (
                        <span className="max-w-full truncate rounded-full bg-[#E3F2FD] px-3 py-1 text-xs font-bold text-[#0D47A1]" title={(m.operationScopes ?? []).map((scope) => `${scope.countryName} · ${scope.regionName}${scope.districtName ? ` · ${scope.districtName}` : ''}`).join(', ')}>
                          {(m.operationScopes?.length ?? 0)} operation area{(m.operationScopes?.length ?? 0) === 1 ? '' : 's'}
                        </span>
                      )}
                      <span className={cn('rounded-full px-3 py-1 text-sm font-bold', st.cls)}>{st.label}</span>
                      {manage && (
                        <Button size="sm" className="ml-auto md:ml-0" variant={m.status === 'suspended' ? 'soft' : 'ghost'} icon={m.status === 'suspended' ? <Play size={16} /> : <Pause size={16} />} onClick={(event) => { event.stopPropagation(); if (m.status === 'suspended') { void resumeMember(m); } else { setPause(m); } }}>
                          {m.status === 'suspended' ? 'Turn back on' : 'Pause'}
                        </Button>
                      )}
                    </div>
                  </motion.li>
                );
              })}
            </ul>
          </Panel>
        ))}

        {roleConfig?.can_manage_roles && (
          <div className="grid min-w-0 gap-6 xl:grid-cols-2">
            <Panel title="Create a department" subtitle="Departments organize access and receive their own dashboard views.">
              <div className="space-y-3">
                <Field label="Department name"><Input value={departmentForm.name} onChange={(event) => setDepartmentForm((current) => ({ ...current, name: event.target.value }))} placeholder="Enter the department name" /></Field>
                <Field label="Description"><Input value={departmentForm.description} onChange={(event) => setDepartmentForm((current) => ({ ...current, description: event.target.value }))} placeholder="Describe the department's responsibilities" /></Field>
                <Field label="Department theme">
                  <input type="color" value={departmentForm.theme_color} onChange={(event) => setDepartmentForm((current) => ({ ...current, theme_color: event.target.value }))} className="h-11 w-full rounded-xl border border-line bg-white p-1" />
                </Field>
                <Button className="w-full sm:w-auto" disabled={savingConfig} onClick={() => { void createDepartment(); }}>Create department</Button>
              </div>
              {roleConfig.departments.length > 0 && (
                <ul className="mt-4 flex flex-wrap gap-2">
                  {roleConfig.departments.map((department) => (
                    <li key={department.id} className="rounded-full px-3 py-1.5 text-sm font-bold text-white" style={{ backgroundColor: department.theme_color }}>{department.name}</li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Create a configurable role" subtitle="A role can grant only permissions you already hold. Assigned users inherit its department dashboard and theme.">
              <div className="space-y-3">
                <Field label="Role name"><Input value={roleForm.name} onChange={(event) => setRoleForm((current) => ({ ...current, name: event.target.value }))} placeholder="Enter the role name" /></Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Department">
                    <Select value={roleForm.department_id} onChange={(event) => setRoleForm((current) => ({ ...current, department_id: event.target.value }))}>
                      {roleConfig.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                    </Select>
                  </Field>
                  <Field label="Account scope">
                    <Select value={roleForm.scope} onChange={(event) => setRoleForm((current) => ({ ...current, scope: event.target.value as DepartmentScope }))}>
                      <option value="platform">Saplaya platform</option>
                      <option value="farm">Farm</option>
                    </Select>
                  </Field>
                </div>
                <fieldset className="max-h-60 min-w-0 space-y-1 overflow-y-auto overscroll-contain rounded-2xl border border-line p-3">
                  <legend className="px-1 text-sm font-bold">Permissions</legend>
                  {PERM_ROWS.filter((row) => me.permissions?.includes(row.perm)).map((row) => (
                    <label key={row.perm} className="flex cursor-pointer items-start gap-3 rounded-xl px-1 py-1.5 text-sm hover:bg-milk">
                      <input
                        type="checkbox"
                        checked={roleForm.permissions.includes(row.perm)}
                        disabled={row.perm === 'dashboard.view' && dashboardRequired}
                        onChange={(event) => setRoleForm((current) => ({
                          ...current,
                          permissions: event.target.checked
                            ? [...new Set([
                              ...current.permissions,
                              row.perm,
                              ...(departmentDashboardPerms.includes(row.perm) ? ['dashboard.view' as Perm] : []),
                            ])]
                            : current.permissions.filter((permission) => permission !== row.perm),
                        }))}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-leaf"
                      />
                      <span className="min-w-0">{row.label}</span>
                    </label>
                  ))}
                </fieldset>
                {dashboardRequired && <p className="text-sm text-ink-mute">Department analytics require the home dashboard permission so the assigned person can open their dashboard.</p>}
                <Button className="w-full sm:w-auto" disabled={savingConfig || !roleConfig.departments.length} onClick={() => { void createRole(); }}>Create role</Button>
              </div>
            </Panel>
          </div>
        )}

        {configError && <p role="alert" className="rounded-2xl bg-[#FFEBEE] p-4 font-semibold text-[#B71C1C]">{configError}</p>}

        <Panel title="Assignable role permissions" subtitle="Only roles whose permissions fit within your own access are shown. The system enforces these permissions on the server.">
          <div className="-mx-4 overflow-x-auto overscroll-x-contain px-4 sm:-mx-2 sm:px-2">
            {options.length ? (
              <table className="w-full border-separate border-spacing-0 text-left text-sm sm:text-base">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 min-w-[9.5rem] bg-white p-2 sm:min-w-[13rem] sm:p-3"><span className="sr-only">Permission</span></th>
                    {options.map((role) => (
                      <th key={role.role_key} className="min-w-[6.5rem] p-2 text-center align-bottom sm:p-3">
                        <span className={cn('inline-block rounded-full px-2.5 py-1 text-xs font-bold sm:px-3 sm:text-sm', 'bg-[#E3F2FD] text-[#0D47A1]', role.role_key === me.role && 'ring-2 ring-ink ring-offset-2')}>{role.name}</span>
                        <span className="mt-1 block text-xs font-medium text-ink-mute">{roleConfig?.departments.find((department) => department.id === role.department_id)?.name ?? role.department_id}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERM_ROWS.map((row) => (
                    <tr key={row.perm}>
                      <td className="sticky left-0 z-10 border-t border-line bg-white p-2 font-semibold shadow-[6px_0_8px_-8px_rgba(21,38,26,0.35)] sm:p-3">{row.label}</td>
                      {options.map((role) => (
                        <td key={role.role_key} className="border-t border-line p-2 text-center sm:p-3">
                          {role.permissions.includes(row.perm)
                            ? <span className="mx-auto grid h-7 w-7 place-items-center rounded-full bg-leaf text-white sm:h-8 sm:w-8" aria-label="Allowed"><Check size={16} strokeWidth={3} /></span>
                            : <span className="mx-auto grid h-7 w-7 place-items-center rounded-full text-ink-mute/60 sm:h-8 sm:w-8" aria-label="Not allowed"><Minus size={16} /></span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="p-3 text-sm text-ink-mute">No roles are available within your permission scope.</p>}
          </div>
          {options.length > 2 && <p className="mt-2 text-xs text-ink-mute md:hidden">Swipe the table sideways to see every role.</p>}
        </Panel>

        <Panel title="Limits that always apply">
          <ul className="grid gap-3 md:grid-cols-2">
            {[
              'A farm can never see another farm’s orders, products, stock or team.',
              'Farms see a customer’s first name and delivery area only. Drivers and the Saplaya team see the phone number.',
              'Nobody can give someone a role above their own. Farm owners can only add farm packers.',
              'Even the Saplaya Owner cannot change a farm’s prices or stock. Farms control their own.',
              'Pausing a person or a farm blocks sign in straight away. Past orders and stock history stay.',
              'Every stock change is written to the stock history with who did it.',
            ].map((t) => (
              <li key={t} className="flex items-start gap-3 rounded-2xl bg-milk p-3.5 text-[15px] sm:p-4">
                <Ban size={18} className="mt-0.5 shrink-0 text-sun-deep" />{t}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Modal open={inviting} onClose={() => { if (!sendingInvite) setInviting(false); }} title="Invite someone">
        <div className="space-y-4">
          <Field label="Full name" error={errors.name}><Input value={form.name} onChange={set('name')} /></Field>
          <Field label="Email" error={errors.email} hint="They get a link to set up their sign in."><Input type="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Role" error={errors.role}>
            <Select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}>
              {options.map((r) => <option key={r.role_key} value={r.role_key}>{r.name} · {roleConfig?.departments.find((department) => department.id === r.department_id)?.name ?? r.department_id}</option>)}
            </Select>
          </Field>
          {!farmId && isFarmRole(form.role, options.find((role) => role.role_key === form.role)?.scope) && (
            <Field label="Which farm?" error={errors.supplierId}>
              <Select value={form.supplierId} onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value }))}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          )}
          {!farmId && !isFarmRole(form.role, options.find((role) => role.role_key === form.role)?.scope) && (
            <>
              <Field label="Assigned operation area" error={errors.scopes} hint={me.operationScopeMode === 'restricted' ? 'New members can only be assigned areas within your own operation areas.' : 'Restrict them to specific countries, regions or districts, or give them global access.'}>
                <Select value={form.scopeMode} onChange={(e) => setForm((f) => ({ ...f, scopeMode: e.target.value as 'global' | 'restricted' }))}>
                  <option value="restricted">Assigned countries and regions only</option>
                  {me.operationScopeMode !== 'restricted' && <option value="global">Global operations</option>}
                </Select>
              </Field>
              {form.scopeMode === 'restricted' && (
                <OperationScopeEditor scopes={form.scopes} onChange={(scopes) => setForm((f) => ({ ...f, scopes }))} />
              )}
            </>
          )}
          <div className="rounded-2xl bg-milk p-4 text-[15px]">
            <p className="font-bold">{options.find((role) => role.role_key === form.role)?.name ?? roleInfo(form.role).label}</p>
            <p className="mt-1 text-ink-soft">They will be assigned only the permissions granted by this role.</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {(options.find((role) => role.role_key === form.role)?.permissions ?? []).map((permission) => (
                <li key={permission} className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold">{PERM_ROWS.find((row) => row.perm === permission)?.label ?? permission}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="ghost" disabled={sendingInvite} onClick={() => setInviting(false)}>Cancel</Button><Button disabled={sendingInvite} onClick={() => { void send(); }}>{sendingInvite ? 'Sending…' : 'Send invitation'}</Button></div>
        </div>
      </Modal>

      <Modal open={!!pause} onClose={() => setPause(null)} title="Pause this person?">
        {pause && (
          <div className="space-y-4">
            <p className="text-lg text-ink-soft"><b className="text-ink">{pause.name}</b> will not be able to sign in until you turn them back on. Their past work stays in the history.</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setPause(null)}>Not now</Button>
              <Button variant="danger" onClick={() => { void pauseMember(); }}>Yes, pause</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Manage team member" wide>
        {editing && (() => {
          const selectedRole = options.find((option) => option.role_key === editForm.role);
          const editFarmRole = isFarmRole(editForm.role, selectedRole?.scope ?? editing.roleScope);
          const st = STATUS[editing.status];
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-leaf-soft font-extrabold text-leaf-deep">{initials(editing.name)}</span>
                <span className={cn('rounded-full px-3 py-1 text-sm font-bold', st.cls)}>{st.label}</span>
                <span className="min-w-0 truncate text-sm text-ink-mute" title={editing.email}>{editing.email}</span>
              </div>
              <Field label="Full name"><Input value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} /></Field>
              <Field label="Role" hint="Changing the role updates their permissions straight away.">
                <Select value={editForm.role} onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value as Role }))}>
                  {!options.some((role) => role.role_key === editing.role) && (
                    <option value={editing.role}>{editing.roleLabel ?? editing.role} (current)</option>
                  )}
                  {options.map((r) => <option key={r.role_key} value={r.role_key}>{r.name} · {roleConfig?.departments.find((department) => department.id === r.department_id)?.name ?? r.department_id}</option>)}
                </Select>
              </Field>
              {editFarmRole ? (
                <Field label="Assigned farm">
                  <Select value={editForm.supplierId} onChange={(e) => setEditForm((f) => ({ ...f, supplierId: e.target.value }))}>
                    <option value="">Choose a farm</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                </Field>
              ) : (
                <>
                  <Field label="Assigned operation area" hint="Global covers every country. Restricted limits them to the listed countries, regions or districts.">
                    <Select value={editForm.scopeMode} onChange={(e) => setEditForm((f) => ({ ...f, scopeMode: e.target.value as 'global' | 'restricted' }))}>
                      <option value="restricted">Assigned countries and regions only</option>
                      {me.operationScopeMode !== 'restricted' && <option value="global">Global operations</option>}
                    </Select>
                  </Field>
                  {editForm.scopeMode === 'restricted' && (
                    <OperationScopeEditor scopes={editForm.scopes} onChange={(scopes) => setEditForm((f) => ({ ...f, scopes }))} />
                  )}
                </>
              )}
              <div className="rounded-2xl bg-milk p-4 text-[15px]">
                <p className="font-bold">Permissions from this role</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {(selectedRole?.permissions ?? editing.permissions ?? []).map((permission) => (
                    <li key={permission} className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold">{PERM_ROWS.find((row) => row.perm === permission)?.label ?? permission}</li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  variant="soft"
                  icon={<Mail size={18} />}
                  disabled={reinviting || editing.status === 'suspended'}
                  title={editing.status === 'suspended' ? 'Turn this person back on before sending a new link.' : undefined}
                  onClick={() => { void sendNewLink(); }}
                >
                  {reinviting ? 'Sending…' : editing.status === 'invited' ? 'Re-send invitation link' : 'Send password set-up link'}
                </Button>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button disabled={savingMember} onClick={() => { void saveEdit(); }}>{savingMember ? 'Saving…' : 'Save changes'}</Button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </>
  );
}

export default function TeamPage() {
  return (
    <Guarded perm="team.view">
      <Team />
    </Guarded>
  );
}
