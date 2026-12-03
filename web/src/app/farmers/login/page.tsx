import type { Metadata } from 'next';
import { TeamLoginForm } from '@/components/team/TeamLoginForm';

export const metadata: Metadata = {
  title: 'Farmer portal sign in | Saplaya',
  description: 'Farms and packers sign in to manage orders, stock and prices on Saplaya.',
  robots: { index: false, follow: false },
};

export default function FarmerLoginPage() {
  return <TeamLoginForm door="farm" />;
}
