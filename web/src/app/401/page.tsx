import type { Metadata } from 'next';
import { ErrorFrame } from '@/components/ErrorFrame';

export const metadata: Metadata = { title: 'Please log in | Saplaya', robots: { index: false, follow: false } };

export default function SignInRequiredPage() {
  return (
    <ErrorFrame
      kind="unauthorized"
      statusCode={401}
      title="Please log in to continue"
      description="This page needs you to be logged in. Customers can log in from the top of the page; farmers and staff use their own doors."
      primaryHref="/login"
      primaryLabel="Choose how to log in"
    />
  );
}
