import { Vendors } from '@/components/landing/Vendors';
import { PublicPage } from '@/components/landing/PublicPage';
import { publicMetadata } from '@/lib/seo';

export const metadata = publicMetadata({
  title: 'For Market Vendors | Saplaya',
  description: 'Sell your market stall’s goods through Saplaya Market to door. Manage orders, stock, prices and sales from the Vendor portal.',
  pathname: '/for-vendors',
});

export default function ForVendorsPage() {
  return (
    <PublicPage pathname="/for-vendors" title="For market vendors" description="Sell your stall’s goods to shoppers across town. Saplaya takes the orders and delivers them, and you run your stall from the Vendor portal.">
      <Vendors />
    </PublicPage>
  );
}
