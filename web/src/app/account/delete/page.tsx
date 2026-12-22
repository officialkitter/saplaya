import Link from 'next/link';
import { Logo } from '@/components/ui/Logo';
import { publicMetadata } from '@/lib/seo';
import { DeleteAccountPanel } from './DeleteAccountPanel';

export const metadata = publicMetadata({
  title: 'Delete your Saplaya account | Saplaya',
  description: 'How to delete your Saplaya account and what happens to your information.',
  pathname: '/account/delete',
});

const STEPS = [
  'In the Saplaya app: open Account, tap Delete account at the bottom, type DELETE and confirm.',
  'On this page: sign in to the account, type DELETE below and confirm.',
];

const DELETED = [
  'Your profile: name, phone number, email and profile photo',
  'Saved addresses and saved payment methods',
  'Shopping lists, order plans, notification settings and messages you sent to support',
  'Saplaya assistant conversations and memory',
  'Your sign-in, including phone sign-in',
];

export default function DeleteAccountPage() {
  return (
    <main className="min-h-screen bg-milk px-5 py-10">
      <article className="mx-auto max-w-3xl rounded-[2rem] border border-line bg-white p-6 shadow-soft sm:p-10">
        <Link href="/" aria-label="Saplaya home"><Logo /></Link>
        <h1 className="mt-8 font-display text-4xl font-extrabold">Delete your Saplaya account</h1>
        <p className="mt-4 text-ink-soft">You can delete your account at any time, from the app or from this page. It takes effect straight away and cannot be undone.</p>
        <div className="mt-8 space-y-7 leading-relaxed text-ink-soft">
          <section>
            <h2 className="font-display text-xl font-extrabold text-ink">How to delete it</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">{STEPS.map((step) => <li key={step}>{step}</li>)}</ul>
          </section>
          <section>
            <h2 className="font-display text-xl font-extrabold text-ink">What is deleted</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">{DELETED.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
          <section>
            <h2 className="font-display text-xl font-extrabold text-ink">What is kept</h2>
            <p className="mt-2">Records of past orders and payments are kept for accounting. Your name, phone number, email, delivery address and exact locations are removed from them, so they are no longer linked to you. Product reviews and questions you wrote stay on the site under the name Former customer.</p>
            <p className="mt-2">If an order is still on its way, wait until it is delivered or cancelled before deleting your account.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-extrabold text-ink">Delete now</h2>
            <div className="mt-3"><DeleteAccountPanel /></div>
          </section>
        </div>
        <p className="mt-10 text-sm text-ink-mute">
          Also read the <Link href="/privacy" className="font-bold text-leaf-deep hover:underline">privacy policy</Link>.
        </p>
      </article>
    </main>
  );
}
