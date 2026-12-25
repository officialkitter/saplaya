import type { Metadata } from 'next';
import { TeamLoginForm } from '@/components/team/TeamLoginForm';

export const metadata: Metadata = {
  title: 'Vendor portal sign in | Saplaya',
  description: 'Market vendors sign in to manage orders, stock, prices and sales on Saplaya.',
  robots: { index: false, follow: false },
};

export default function VendorLoginPage() {
  return <TeamLoginForm door="vendor" />;
}
