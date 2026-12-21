import type { Metadata } from 'next';
import { InstallPage } from '@/eoffice/InstallPage';

export const metadata: Metadata = {
  title: 'Get the eOffice app',
  description: 'Install the eOffice on Android, iPhone or a computer.',
  robots: { index: false, follow: false },
};

export default function EOfficeInstall() {
  return <InstallPage />;
}
