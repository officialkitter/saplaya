import type { Metadata } from 'next';
import { TeamLoginForm } from '@/components/team/TeamLoginForm';

export const metadata: Metadata = {
  title: 'Employee login | Saplaya',
  description: 'Saplaya staff sign in to the operations panel.',
  robots: { index: false, follow: false },
};

export default function StaffLoginPage() {
  return <TeamLoginForm door="admin" />;
}
