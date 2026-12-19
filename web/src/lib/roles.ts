import type { BuiltinRole, Perm, Role } from './types';

/** Fallback permissions for built-in roles. The backend remains the authorization gatekeeper. */
export const PERMS: Record<BuiltinRole, Perm[]> = {
  platform_owner: [
    'dashboard.view', 'orders.view', 'orders.update_status', 'products.view',
    'products.edit',
    'catalog.manage', 'stock.adjust',
    'inventory.view', 'suppliers.view_all', 'suppliers.manage', 'team.view',
    'team.manage', 'settings.manage',
    'finance.view', 'marketing.view', 'stores.view', 'system.view', 'team.roles.manage',
    'management.view', 'management.manage', 'claims.view', 'claims.claim',
  ],
  platform_manager: [
    'dashboard.view', 'orders.view', 'orders.update_status', 'products.view',
    'products.edit', 'catalog.manage', 'inventory.view', 'suppliers.view_all', 'suppliers.manage',
    'team.view', 'team.manage', 'claims.view', 'claims.claim',
  ],
  supplier_owner: [
    'dashboard.view', 'orders.view', 'orders.update_status', 'products.view',
    'products.edit', 'stock.adjust', 'inventory.view', 'team.view', 'team.manage', 'claims.view', 'claims.claim',
  ],
  supplier_staff: [
    'dashboard.view', 'orders.view', 'orders.update_status', 'products.view',
    'products.edit', 'stock.adjust', 'inventory.view', 'claims.view', 'claims.claim',
  ],
  driver: ['orders.view', 'orders.update_status', 'claims.view', 'claims.claim'],
  supervisor: [
    'dashboard.view', 'orders.view', 'orders.update_status', 'products.view',
    'products.edit', 'catalog.manage', 'stock.adjust', 'inventory.view',
    'suppliers.view_all', 'suppliers.manage', 'team.view', 'team.manage',
    'settings.manage', 'finance.view', 'marketing.view', 'stores.view',
    'system.view', 'team.roles.manage', 'management.view', 'management.manage',
    'claims.view', 'claims.claim',
  ],
};

export const can = (role: Role | undefined | null, perm: Perm, assignedPermissions?: Perm[]): boolean => {
  if (!role) return false;
  if (assignedPermissions) return assignedPermissions.includes(perm);
  return PERMS[role as BuiltinRole]?.includes(perm) ?? false;
};

export const isFarmRole = (role: Role, scope?: 'platform' | 'farm') =>
  scope ? scope === 'farm' : role === 'supplier_owner' || role === 'supplier_staff';
export const isPlatformRole = (role: Role, scope?: 'platform' | 'farm') => !isFarmRole(role, scope);

export interface RoleInfo {
  label: string;
  scope: 'Saplaya team' | 'Farm team';
  blurb: string;
  badge: string; // tailwind classes
  cannot: string[];
}

export const ROLE_INFO: Record<BuiltinRole, RoleInfo> = {
  platform_owner: {
    label: 'Owner',
    scope: 'Saplaya team',
    blurb: 'Runs Saplaya. Sees every farm and decides who can do what.',
    badge: 'bg-leaf text-white',
    cannot: ["Change a farm's stock (farm teams control their inventory)"],
  },
  platform_manager: {
    label: 'Operations manager',
    scope: 'Saplaya team',
    blurb: 'Approves farms, manages product listings and invites team members, and keeps orders moving.',
    badge: 'bg-sprout text-white',
    cannot: ['Change delivery fees and settings'],
  },
  supplier_owner: {
    label: 'Farm owner',
    scope: 'Farm team',
    blurb: 'Runs one farm: listings, stock, orders, farm staff and requests for shared-price changes.',
    badge: 'bg-sun text-ink',
    cannot: ['Set shared customer prices directly', 'See other farms', 'See customer phone numbers or full names', 'Add anyone except farm staff'],
  },
  supplier_staff: {
    label: 'Farm packer',
    scope: 'Farm team',
    blurb: "Manages the farm's product listings, packs orders and adds stock when a harvest arrives.",
    badge: 'bg-sun-soft text-ink ring-1 ring-sun-deep/40',
    cannot: ['Set shared customer prices directly', 'Invite team members', 'See other farms', 'See customer phone numbers'],
  },
  driver: {
    label: 'Driver',
    scope: 'Saplaya team',
    blurb: 'Takes packed orders to customers and marks them delivered.',
    badge: 'bg-[#F3E5F5] text-[#7B1FA2]',
    cannot: ['Pack or cancel orders', 'See products, stock or money', 'See the team'],
  },
  supervisor: {
    label: 'Supervisor',
    scope: 'Saplaya team',
    blurb: 'Supervises operations, products, claims and team workflows.',
    badge: 'bg-leaf text-white',
    cannot: [],
  },
};

export const ROLE_ORDER: BuiltinRole[] = [
  'platform_owner',
  'platform_manager',
  'supervisor',
  'supplier_owner',
  'supplier_staff',
  'driver',
];

export const PERM_ROWS: { perm: Perm; label: string }[] = [
  { perm: 'dashboard.view', label: 'See the home summary' },
  { perm: 'orders.view', label: 'See orders' },
  { perm: 'orders.update_status', label: 'Move orders forward or cancel them' },
  { perm: 'products.view', label: 'See products' },
  { perm: 'products.edit', label: 'Manage farm listings and request price updates' },
  { perm: 'catalog.manage', label: 'Approve and set shared catalog prices' },
  { perm: 'stock.adjust', label: 'Add stock when a harvest arrives' },
  { perm: 'inventory.view', label: 'See stock history' },
  { perm: 'suppliers.view_all', label: 'See every farm' },
  { perm: 'suppliers.manage', label: 'Approve, add or pause farms' },
  { perm: 'team.view', label: 'See team members' },
  { perm: 'team.manage', label: 'Invite or pause team members' },
  { perm: 'settings.manage', label: 'Change delivery fees and settings' },
  { perm: 'finance.view', label: 'See finance and payment summaries' },
  { perm: 'marketing.view', label: 'See product and customer demand analytics' },
  { perm: 'stores.view', label: 'See farm/store performance summaries' },
  { perm: 'system.view', label: 'See platform administration metrics' },
  { perm: 'team.roles.manage', label: 'Create departments and configurable roles' },
  { perm: 'management.view', label: 'View employee activities and commission details' },
  { perm: 'management.manage', label: 'Manage employee scopes, order assignments and commission targets' },
  { perm: 'claims.view', label: 'View order claims and claim history' },
  { perm: 'claims.claim', label: 'Claim and release employee orders' },
  { perm: 'eoffice.intake', label: 'e-Office: take orders and make quotations' },
  { perm: 'eoffice.procure', label: 'e-Office: buy at the market and log prices' },
  { perm: 'eoffice.approve', label: 'e-Office: approve low-margin purchases' },
  { perm: 'eoffice.dispatch', label: 'e-Office: pack and dispatch orders' },
  { perm: 'eoffice.ledger', label: 'e-Office: see the margin ledger and audit log' },
  { perm: 'eoffice.manage', label: 'e-Office: manage hubs and margin rules' },
];

/** Which roles a person is allowed to hand out. Nobody can create a role above their own. */
export const ASSIGNABLE: Record<BuiltinRole, BuiltinRole[]> = {
  platform_owner: ['platform_manager', 'driver', 'supplier_owner', 'supplier_staff'],
  platform_manager: [],
  supervisor: [],
  supplier_owner: ['supplier_staff'],
  supplier_staff: [],
  driver: [],
};

export function roleInfo(role: Role, label?: string, scope?: 'platform' | 'farm'): RoleInfo {
  const builtin = ROLE_INFO[role as BuiltinRole];
  if (builtin) return builtin;
  return {
    label: label ?? role.replace(/[_-]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
    scope: scope === 'farm' ? 'Farm team' : 'Saplaya team',
    blurb: 'Custom role managed by your Saplaya administrator.',
    badge: 'bg-[#E3F2FD] text-[#0D47A1]',
    cannot: [],
  };
}
