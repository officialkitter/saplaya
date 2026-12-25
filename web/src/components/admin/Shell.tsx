'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { motion } from 'framer-motion';
import {
  ClipboardList, LayoutDashboard, LogOut, Menu, Package, Settings as SettingsIcon, UserRound,
  Tractor, Users, Warehouse, X, Tags, BriefcaseBusiness, HandCoins, MessagesSquare, Image as ImageIcon, TicketPercent,
  type LucideIcon,
} from 'lucide-react';
import { navIcon, type NavIconComponent } from '@/components/ui/NavIcon';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Logo, LogoMark } from '@/components/ui/Logo';
import { cn, initials } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { can, isFarmRole, roleInfo } from '@/lib/roles';
import { fetchAdmin, getSupabase } from '@/lib/supabase';
import { bootMessage, lastDoor, teamLoginHref } from '@/lib/team-door';
import { useBoot, useDB, useMe, useScope, useToast } from '@/lib/store';
import { loadAdminData } from '@/lib/admin-data';
import type { Perm } from '@/lib/types';

interface NavItem { href: string; label: string; icon: LucideIcon | NavIconComponent; perm: Perm; exact?: boolean }

const HighlightsIcon = navIcon('highlights');
const VendorIcon = navIcon('vendor');

function navFor(farm: boolean, vendor = false): NavItem[] {
  return [
    { href: '/admin', label: 'Home', icon: LayoutDashboard, perm: 'dashboard.view', exact: true },
    { href: '/admin/orders', label: 'Orders', icon: ClipboardList, perm: 'orders.view' },
    { href: '/admin/claims', label: 'Claims', icon: HandCoins, perm: 'claims.view' },
    { href: '/admin/products', label: vendor ? 'My stall’s goods' : farm ? 'My products' : 'Products', icon: Package, perm: 'products.view' },
    { href: '/admin/catalog', label: 'Shared catalog', icon: Tags, perm: 'catalog.manage' },
    { href: '/admin/photos', label: 'Product photos', icon: ImageIcon, perm: 'catalog.manage' },
    { href: '/admin/highlights', label: 'Highlights', icon: HighlightsIcon, perm: 'catalog.manage' },
    { href: '/admin/feedback', label: 'Reviews and questions', icon: MessagesSquare, perm: 'catalog.manage' },
    { href: '/admin/inventory', label: 'Stock history', icon: Warehouse, perm: 'inventory.view' },
    { href: '/admin/suppliers', label: 'Farms', icon: Tractor, perm: 'suppliers.view_all' },
    ...(farm ? [] : [{ href: '/admin/vendors', label: 'Market vendors', icon: VendorIcon, perm: 'suppliers.view_all' as Perm }]),
    { href: '/admin/team', label: 'Team and roles', icon: Users, perm: 'team.view' },
    { href: '/admin/management', label: 'Management', icon: BriefcaseBusiness, perm: 'management.view' },
    { href: '/admin/pricing', label: 'Pricing and promos', icon: TicketPercent, perm: 'settings.manage' },
    { href: '/admin/settings', label: 'Settings', icon: SettingsIcon, perm: 'settings.manage' },
  ];
}

function SidebarBody({ onNavigate, animatedPill = true }: { onNavigate?: () => void; animatedPill?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { me, farmId, suppliers, orders } = useScope();
  const logout = useDB((s) => s.logout);
  const applications = useDB((s) => s.applications);
  const push = useToast((s) => s.push);
  const { currency, setCurrency, currencies, ratesLoading, ratesUnavailable } = useGlobalMarket();
  const [memberships, setMemberships] = useState<Array<{ id: string; role_label: string; role_scope: 'platform' | 'farm'; supplier_name?: string | null; supplier_channel?: 'farm' | 'market' | null }>>([]);
  useEffect(() => {
    if (!me) return;
    let active = true;
    void fetchAdmin<Array<{ id: string; role_label: string; role_scope: 'platform' | 'farm'; supplier_name?: string | null; supplier_channel?: 'farm' | 'market' | null }>>('/admin/memberships')
      .then((result) => { if (active) setMemberships(result); })
      .catch(() => { if (active) setMemberships([]); });
    return () => { active = false; };
  }, [me?.id]);
  const switchMembership = async (memberId: string) => {
    if (!me) return;
    if (memberId === me.id) return;
    window.localStorage.setItem('saplaya.team.member', memberId);
    const data = await loadAdminData();
    useDB.setState(data);
    router.replace('/admin');
  };
  if (!me) return null;

  const info = roleInfo(me.role, me.roleLabel, me.roleScope);
  const farm = farmId ? suppliers.find((s) => s.id === farmId) : null;
  const items = navFor(isFarmRole(me.role, me.roleScope), me.supplierChannel === 'market').filter((i) => can(me.role, i.perm, me.permissions));
  const newOrders = orders.filter((o) => o.status === 'pending').length;
  const newApps = applications.filter((a) => a.status === 'new' && a.channel !== 'market').length;
  const newVendorApps = applications.filter((a) => a.status === 'new' && a.channel === 'market').length;

  const badgeFor = (href: string) => {
    if (href === '/admin/orders') return me.role === 'driver' ? 0 : newOrders;
    if (href === '/admin/suppliers') return newApps;
    if (href === '/admin/vendors') return newVendorApps;
    return 0;
  };

  async function signOut() {
    const { error } = await getSupabase().auth.signOut();
    if (error) {
      push(userFacingMessage(error, 'Could not load this page. Please try again.'), 'bad');
      return;
    }
    logout();
    router.replace(teamLoginHref());
  }

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-6">
        <Link href="/admin" onClick={onNavigate} aria-label="Saplaya home"><Logo /></Link>
        <p className="mt-4 rounded-2xl px-3.5 py-2 text-sm font-bold text-white" style={{ backgroundColor: me.departmentTheme ?? '#2E7D32' }}>
          {farm ? farm.name : 'Saplaya team'}{farm && me.supplierChannel === 'market' ? ' · Market vendor' : ''}
        </p>
      </div>

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3" aria-label="Admin">
        {items.map((it) => {
          const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
          const Icon = it.icon;
          const badge = badgeFor(it.href);
          return (
            <Link
              key={it.href}
              href={it.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex items-center gap-3.5 rounded-2xl px-4 py-3.5 text-[17px] font-bold transition-colors',
                active ? 'text-white' : 'text-ink-soft hover:bg-leaf-soft',
                active && !animatedPill && 'bg-leaf shadow-soft',
              )}
            >
              {/* Shared-layout animation is desktop-only: inside the exiting mobile drawer it can stall AnimatePresence. */}
              {active && animatedPill && (
                <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-2xl bg-leaf shadow-soft" transition={{ type: 'spring', damping: 26, stiffness: 340 }} />
              )}
              <Icon size={23} className="relative" />
              <span className="relative flex-1">{it.label}</span>
              {badge > 0 && (
                <span className={cn('relative grid min-w-[26px] place-items-center rounded-full px-2 py-0.5 text-sm font-extrabold', active ? 'bg-sun text-ink' : 'bg-sun-deep text-ink')}>
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
        <Link
          href="/admin/account"
          onClick={onNavigate}
          aria-current={pathname === '/admin/account' ? 'page' : undefined}
          className={cn('flex items-center gap-3.5 rounded-2xl px-4 py-3.5 text-[17px] font-bold transition-colors', pathname === '/admin/account' ? 'bg-leaf text-white shadow-soft' : 'text-ink-soft hover:bg-leaf-soft')}
        >
          <UserRound size={23} />
          <span>My account</span>
        </Link>
        <div className="px-4 py-3">
          <label className="block text-sm font-bold text-ink-soft">
            Display currency
            <select
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              disabled={ratesLoading}
              className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-white px-3 text-base text-ink focus:outline-none focus:ring-4 focus:ring-sprout/15"
            >
              {!currencies.includes(currency) && <option value={currency}>{currency}</option>}
              {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          {ratesLoading && <p role="status" className="mt-1 text-xs text-ink-mute">Loading exchange rates; prices may appear in TZS.</p>}
          {ratesUnavailable && <p role="status" className="mt-1 text-xs text-ink-mute">Some exchange rates are unavailable. Current display currency: {currency}.</p>}
          {!ratesLoading && !ratesUnavailable && currency !== 'TZS' && <p className="mt-1 text-xs text-ink-mute">Enter amounts in {currency}. Values are converted to TZS for accounting.</p>}
        </div>
      </nav>

      <div className="m-3 shrink-0 rounded-3xl border border-line bg-milk p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-leaf font-extrabold text-white">{initials(me.name)}</span>
          <div className="min-w-0">
            <p className="truncate font-bold">{me.name}</p>
            <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-xs font-bold', info.badge)}>{info.label}</span>
          </div>
        </div>
        {memberships.length > 1 && (
          <label className="mt-3 block text-xs font-bold text-ink-mute">
            Active role
            <select
              value={me.id}
              onChange={(event) => { void switchMembership(event.target.value); }}
              className="mt-1 block min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink"
            >
              {memberships.map((membership) => (
                <option key={membership.id} value={membership.id}>
                  {membership.supplier_channel === 'market' ? membership.role_label.replace(/^Farm\b/, 'Stall') : membership.role_label}{membership.supplier_channel === 'market' ? ` · ${membership.supplier_name ?? 'Market vendor'}` : membership.role_scope === 'farm' ? ` · ${membership.supplier_name ?? 'Farm'}` : ' · Saplaya'}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          onClick={() => { void signOut(); }}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 font-bold text-ink-soft transition hover:bg-white"
        >
          <LogOut size={18} /> Sign out
        </button>
      </div>
    </div>
  );
}

function BootScreen({ error, retry }: { error: string | null; retry: () => void }) {
  // Read after mount so the server and browser render the same first frame.
  const [message, setMessage] = useState(bootMessage(null));
  useEffect(() => { setMessage(bootMessage(lastDoor())); }, []);
  return (
    <div className="grid min-h-screen place-items-center bg-milk px-5">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <motion.div animate={{ scale: [1, 1.15, 1] }} transition={{ duration: 1.1, repeat: Infinity }}>
          <LogoMark size={64} />
        </motion.div>
        <p role={error ? 'alert' : 'status'} className="font-semibold text-ink-soft">{error ?? message}</p>
        {error && (
          <button type="button" onClick={retry} className="rounded-xl bg-leaf px-5 py-3 font-bold text-white">
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const ready = useBoot((s) => s.ready);
  const bootError = useBoot((s) => s.error);
  const retry = useBoot((s) => s.retry);
  const me = useMe();
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    menuRef.current?.toggleAttribute('inert', !menu);
  }, [menu, ready, me, bootError]);

  useEffect(() => {
    if (ready && !me && !bootError) router.replace(teamLoginHref());
  }, [ready, me, bootError, router]);

  useEffect(() => { setMenu(false); }, [pathname]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => { if (desktop.matches) setMenu(false); };
    window.addEventListener('keydown', close);
    desktop.addEventListener('change', onResize);
    return () => {
      window.removeEventListener('keydown', close);
      desktop.removeEventListener('change', onResize);
    };
  }, [menu]);

  if (!ready || !me || bootError) return <BootScreen error={bootError} retry={retry} />;

  return (
    <div className="min-h-screen bg-milk">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r border-line bg-white lg:block">
        <SidebarBody />
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line bg-white px-4 lg:hidden">
        <Link href="/admin" aria-label="Saplaya home"><Logo /></Link>
        <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-leaf-soft">
          <Menu size={26} />
        </button>
      </header>

      {/* Always mounted and toggled with CSS: an exit animation can never leave an invisible layer that swallows taps. */}
      <div
        ref={menuRef}
        aria-hidden={!menu}
        className={cn('fixed inset-0 z-50 overscroll-contain lg:hidden', menu ? 'visible' : 'pointer-events-none invisible transition-[visibility] delay-200')}
      >
        <div
          className={cn('absolute inset-0 bg-ink/40 transition-opacity duration-200', menu ? 'opacity-100' : 'opacity-0')}
          onClick={() => setMenu(false)}
        />
        <div
          role="dialog" aria-modal="true" aria-label="Admin menu"
          className={cn(
            'absolute inset-y-0 left-0 w-[300px] max-w-[88vw] overflow-y-auto overscroll-contain bg-white shadow-lift transition-transform duration-200 ease-out will-change-transform',
            menu ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <button type="button" onClick={() => setMenu(false)} aria-label="Close menu" className="absolute right-3 top-4 z-10 grid h-10 w-10 place-items-center rounded-xl hover:bg-leaf-soft">
            <X size={22} />
          </button>
          <SidebarBody onNavigate={() => setMenu(false)} animatedPill={false} />
        </div>
      </div>

      <main className="min-w-0 overflow-x-clip lg:pl-72">
        <div className="mx-auto min-w-0 max-w-7xl px-3.5 py-6 sm:px-6 sm:py-7 lg:px-8 lg:py-10">{children}</div>
      </main>
    </div>
  );
}
