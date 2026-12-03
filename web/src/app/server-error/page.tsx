import type { Metadata } from 'next';
import { ErrorFrame } from '@/components/ErrorFrame';

export const metadata: Metadata = { title: 'Something went wrong | Saplaya', robots: { index: false, follow: false } };

export default function ServiceUnavailablePage() {
  return (
    <ErrorFrame
      kind="server"
      statusCode={500}
      title="Something spilled on our side"
      description="We couldn’t complete that request. It’s not you; please try again in a moment. Your basket is safe."
    />
  );
}
