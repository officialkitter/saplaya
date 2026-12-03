import type { Metadata } from 'next';
import { ErrorFrame } from '@/components/ErrorFrame';

export const metadata: Metadata = { title: 'No access | Saplaya', robots: { index: false, follow: false } };

export default function AccessUnavailablePage() {
  return (
    <ErrorFrame
      kind="forbidden"
      statusCode={403}
      title="This page isn’t open to your account"
      description="You’re logged in, but this account can’t open this page. If you think it should, ask your Saplaya administrator."
    />
  );
}
