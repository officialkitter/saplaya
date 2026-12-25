import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BriefcaseBusiness, Sprout, Store } from 'lucide-react';
import { Logo } from '@/components/ui/Logo';
import { DOOR_LOGIN } from '@/lib/team-door';

export const metadata: Metadata = {
  title: 'Sign in | Saplaya',
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ passwordReset?: string }> };

/** Legacy /login: a chooser between the Farmer portal and Employee login. */
export default async function LoginChooserPage({ searchParams }: Props) {
  const { passwordReset } = await searchParams;
  const suffix = passwordReset === 'success' ? '?passwordReset=success' : '';
  const doors = [
    { href: `${DOOR_LOGIN.farm}${suffix}`, icon: Sprout, title: 'I’m a farmer', body: 'Farms and packers: manage orders, stock and prices.' },
    { href: `${DOOR_LOGIN.vendor}${suffix}`, icon: Store, title: 'I sell at a market', body: 'Market vendors: manage your stall’s orders, stock, prices and sales.' },
    { href: `${DOOR_LOGIN.admin}${suffix}`, icon: BriefcaseBusiness, title: 'I work at Saplaya', body: 'Managers, drivers, agents and support staff.' },
  ];
  return (
    <main className="grid min-h-screen place-items-center bg-milk px-5 py-12">
      <div className="w-full max-w-4xl">
        <Link href="/" aria-label="Back to Saplaya" className="inline-block"><Logo /></Link>
        <h1 className="mt-8 font-display text-4xl font-extrabold tracking-tight">Who’s signing in?</h1>
        <p className="mt-2 text-lg text-ink-soft">Shopping with us? Use <b>Register / Log in</b> at the top of the <Link href="/" className="font-bold text-leaf-deep underline">store</Link>.</p>
        {suffix && <p role="status" className="mt-4 rounded-2xl bg-leaf-soft p-3 font-semibold text-leaf-deep">Your password has been updated. Choose your sign-in below.</p>}
        <ul className="mt-8 grid gap-4 sm:grid-cols-3">
          {doors.map(({ href, icon: Icon, title, body }) => (
            <li key={href}>
              <Link href={href} className="group flex h-full flex-col rounded-3xl border border-line bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift motion-reduce:hover:translate-y-0">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-leaf-soft text-leaf-deep"><Icon size={24} aria-hidden /></span>
                <span className="mt-4 font-display text-xl font-extrabold">{title}</span>
                <span className="mt-1 flex-1 text-ink-soft">{body}</span>
                <span className="mt-4 inline-flex items-center gap-1 font-bold text-leaf-deep">Continue <ArrowRight size={17} aria-hidden className="transition group-hover:translate-x-0.5" /></span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
