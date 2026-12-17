'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { motion } from 'framer-motion';
import { EyeOff, GitMerge, ImagePlus, PackagePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Guarded, PageHeader } from '@/components/admin/Guard';
import { RestockModal } from '@/components/admin/RestockModal';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Bits';
import { Field, Input, Select } from '@/components/ui/Fields';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { Modal } from '@/components/ui/Modal';
import { SmartImage } from '@/components/ui/SmartImage';
import { cn, formatNum } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { can } from '@/lib/roles';
import { isLow } from '@/lib/stats';
import { fetchAdmin, getSupabase } from '@/lib/supabase';
import { useDB, useScope, useToast } from '@/lib/store';
import type { Product, Supplier } from '@/lib/types';
import { tierPrices } from '@/lib/volume';

const CATEGORIES = [
  'Vegetables', 'Leafy', 'Fruit', 'Grains', 'Herbs & spices', 'Tubers & roots', 'Legumes',
  'Nuts & seeds', 'Dairy & eggs', 'Meat & fish', 'Beverages', 'Other cooking essentials',
];
const UNITS = ['kg', 'g', 'bunch', 'piece', 'head', 'cob', 'litre', 'ml', 'tray', 'dozen', 'bag', 'sack', 'crate'];
const CUSTOM_OPTION = '__custom__';

interface Form {
  name: string; category: string; unit: string; retail: string; wholesale: string;
  min: string; low: string; image: string; opening: string; active: boolean; supplierId: string;
}
const blank: Form = { name: '', category: 'Vegetables', unit: 'kg', retail: '', wholesale: '', min: '10', low: '10', image: '', opening: '0', active: true, supplierId: '' };
const fromProduct = (p: Product): Form => ({
  name: p.name, category: p.category, unit: p.unit, retail: String(p.retailPrice), wholesale: String(p.wholesalePrice),
  min: String(p.wholesaleMinQty), low: String(p.lowStockAt), image: p.image, opening: '0', active: p.active, supplierId: p.supplierId,
});

type StockableCatalogItem = {
  id: string;
  name: string;
  category: string;
  unit: string;
  retail_price: number;
  wholesale_price: number;
  image_url: string | null;
  price_approved: boolean;
};
type StockableListing = {
  id: string;
  catalog_product_id: string | null;
  name: string;
  stock: number;
  active: boolean;
};
type StockableCatalogResponse = { items: StockableCatalogItem[]; listings: StockableListing[] };

function Products() {
  const { formatPrice } = useGlobalMarket();
  const { me, farmId, suppliers, products } = useScope();
  const addProduct = useDB((s) => s.addProduct);
  const updateProduct = useDB((s) => s.updateProduct);
  const stockCatalogProduct = useDB((s) => s.stockCatalogProduct);
  const publishCatalogProduct = useDB((s) => s.publishCatalogProduct);
  const mergeProduct = useDB((s) => s.mergeProduct);
  const archiveProduct = useDB((s) => s.archiveProduct);
  const push = useToast((s) => s.push);

  const [q, setQ] = useState('');
  const [farm, setFarm] = useState('all');
  const [stockFarmId, setStockFarmId] = useState(farmId ?? '');
  const [stockCatalog, setStockCatalog] = useState<StockableCatalogResponse | null>(null);
  const [stockCatalogLoading, setStockCatalogLoading] = useState(false);
  const [stockCatalogBusyId, setStockCatalogBusyId] = useState<string | null>(null);
  const [stockQuantity, setStockQuantity] = useState('10');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [restockId, setRestockId] = useState<string | null>(null);
  const [mergeSource, setMergeSource] = useState<Product | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [removingProduct, setRemovingProduct] = useState<Product | null>(null);
  const [productActionBusy, setProductActionBusy] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingProductPhoto, setUploadingProductPhoto] = useState(false);
  const [form, setForm] = useState<Form>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pricingPercentages, setPricingPercentages] = useState({ wholesale: 70, bulk: 65, mega_bulk: 55 });
  const [pricingPolicyReady, setPricingPolicyReady] = useState(false);

  const farmName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);
  // Categories and units stay open-ended: every value already used in the system is offered, plus a custom entry.
  const categoryOptions = useMemo(() => [...new Set([
    ...CATEGORIES,
    ...products.map((p) => p.category).filter(Boolean),
    ...(stockCatalog?.items ?? []).map((item) => item.category).filter(Boolean),
  ])], [products, stockCatalog]);
  const unitOptions = useMemo(() => [...new Set([
    ...UNITS,
    ...products.map((p) => p.unit).filter(Boolean),
    ...(stockCatalog?.items ?? []).map((item) => item.unit).filter(Boolean),
  ])], [products, stockCatalog]);
  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter((p) => (farm === 'all' || p.supplierId === farm) && (!t || p.name.toLowerCase().includes(t) || p.category.toLowerCase().includes(t)));
  }, [products, q, farm]);

  const activeFarms = useMemo(() => suppliers.filter((supplier) => supplier.status === 'active'), [suppliers]);
  const stockTargetFarmId = farmId ?? stockFarmId;
  const loadStockCatalog = useCallback(async () => {
    if (!stockTargetFarmId) {
      setStockCatalog(null);
      return;
    }
    setStockCatalogLoading(true);
    try {
      const result = await fetchAdmin<StockableCatalogResponse>(
        `/admin/stockable-catalog?supplier_id=${encodeURIComponent(stockTargetFarmId)}`,
      );
      setStockCatalog(result);
    } catch (error) {
      push(userFacingMessage(error, 'Could not load shared products.'), 'bad');
    } finally {
      setStockCatalogLoading(false);
    }
  }, [push, stockTargetFarmId]);

  useEffect(() => {
    if (!farmId && !stockFarmId && activeFarms[0]) setStockFarmId(activeFarms[0].id);
  }, [activeFarms, farmId, stockFarmId]);

  useEffect(() => {
    if (can(me?.role, 'stock.adjust', me?.permissions)) void loadStockCatalog();
  }, [loadStockCatalog, me?.role]);

  useEffect(() => {
    void fetchAdmin<typeof pricingPercentages>('/admin/pricing-policy')
      .then((policy) => {
        setPricingPercentages(policy);
        setPricingPolicyReady(true);
      })
      .catch((error: unknown) => {
        push(userFacingMessage(error, 'Could not load automatic pricing rules.'), 'bad');
      });
  }, [push]);

  if (!me) return null;
  const canEdit = can(me.role, 'products.edit', me.permissions);
  const canStock = can(me.role, 'stock.adjust', me.permissions);
  const canManageRecords = !farmId && can(me.role, 'suppliers.manage', me.permissions);
  const visibleCatalog = (stockCatalog?.items ?? []).filter((item) => {
    const text = q.trim().toLowerCase();
    return !text || `${item.name} ${item.category}`.toLowerCase().includes(text);
  });
  const pendingApproval = visible.filter((product) => product.approvalStatus === 'pending');
  const approvedListings = visible.filter((product) => product.approvalStatus !== 'pending');
  const listingByCatalog = new Map((stockCatalog?.listings ?? []).map((listing) => [
    listing.catalog_product_id ?? `name:${listing.name.trim().toLowerCase()}`,
    listing,
  ]));

  async function addSharedStock(item: StockableCatalogItem) {
    if (!stockTargetFarmId) {
      push('Choose an active farm first.', 'bad');
      return;
    }
    const quantity = Number(stockQuantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
      push('Enter a stock quantity greater than zero and at most 10,000.', 'bad');
      return;
    }
    setStockCatalogBusyId(item.id);
    try {
      const result = await stockCatalogProduct(item.id, stockTargetFarmId, quantity);
      if (result.already_stocked) {
        push(`${item.name} already has stock at this farm. No changes were made.`);
      } else {
        push(`${item.name} was added with ${formatNum(quantity)} ${item.unit} of stock.`);
      }
      await loadStockCatalog();
    } catch (error) {
      push(userFacingMessage(error, 'Could not add this product to the farm.'), 'bad');
    } finally {
      setStockCatalogBusyId(null);
    }
  }

  async function publishSharedProduct(item: StockableCatalogItem) {
    if (!stockTargetFarmId) return;
    setStockCatalogBusyId(item.id);
    try {
      await publishCatalogProduct(item.id, stockTargetFarmId);
      push(`${item.name} is now available in the shop.`);
      await loadStockCatalog();
    } catch (error) {
      push(userFacingMessage(error, 'Could not make this product available.'), 'bad');
    } finally {
      setStockCatalogBusyId(null);
    }
  }

  async function mergeFarmProductRecords() {
    if (!mergeSource || !mergeTargetId) return;
    setProductActionBusy(true);
    try {
      await mergeProduct(mergeSource.id, mergeTargetId);
      push(`${mergeSource.name} was merged. Its inventory and history were preserved.`);
      setMergeSource(null);
      setMergeTargetId('');
    } catch (error) {
      push(userFacingMessage(error, 'Could not merge these products.'), 'bad');
    } finally {
      setProductActionBusy(false);
    }
  }

  async function removeFarmProduct() {
    if (!removingProduct) return;
    setProductActionBusy(true);
    try {
      const archived = await archiveProduct(removingProduct.id);
      push(archived
        ? `${removingProduct.name} was archived; its order and inventory history was retained.`
        : `${removingProduct.name} was deleted.`);
      setRemovingProduct(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not remove this product.'), 'bad');
    } finally {
      setProductActionBusy(false);
    }
  }

  function openForm(p: Product | 'new') {
    setForm(p === 'new'
      ? { ...blank, supplierId: farmId ?? activeFarms[0]?.id ?? '' }
      : fromProduct(p));
    setErrors({});
    setEditing(p);
  }
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function uploadProductPhoto(file: File | undefined) {
    if (!file) return;
    // HEIC (iPhone) photos do not show in Chrome or on Android, so they are not accepted.
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      push('Choose a JPG, PNG or WebP photo. On iPhone, set Camera > Formats to Most Compatible.', 'bad');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      push('Choose a product photo smaller than 5 MB.', 'bad');
      return;
    }
    setUploadingProductPhoto(true);
    try {
      const signed = await fetchAdmin<{ path: string; token: string; public_url: string }>('/admin/catalog-photo-upload', {
        method: 'POST',
        body: JSON.stringify({ content_type: file.type }),
      });
      const { error } = await getSupabase().storage.from('catalog-product-images')
        .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      const photo = await preparedPhoto(signed.public_url);
      setForm((current) => ({ ...current, image: photo.url }));
      push(photo.cleaned ? 'Product photo uploaded on a clean white background.' : 'Product photo uploaded. It could not be cleaned automatically.');
    } catch (error) {
      push(userFacingMessage(error, 'Could not upload this product photo.'), 'bad');
    } finally {
      setUploadingProductPhoto(false);
    }
  }

  async function save() {
    if (!pricingPolicyReady) {
      push('Wait for the owner pricing rules to load before saving.', 'bad');
      return;
    }
    const err: Record<string, string> = {};
    const retail = Number(form.retail);
    const wholesale = tierPrices(retail, pricingPercentages).wholesale;
    if (form.name.trim().length < 2) err.name = 'Give the product a name.';
    if (!form.category.trim()) err.category = 'Enter the product type.';
    if (!form.unit.trim()) err.unit = 'Enter the sales unit.';
    if (!Number.isSafeInteger(retail) || retail < 2) err.retail = 'Enter a whole base TZS retail price of at least 2.';
    if (!(Number(form.min) > 0)) err.min = 'Enter the smallest bulk order.';
    const targetFarmId = farmId ?? form.supplierId;
    if (!farmId && !targetFarmId) err.supplierId = 'Choose a farm.';
    setErrors(err);
    if (Object.keys(err).length || !me || !targetFarmId || savingProduct) return;

    const base = {
      name: form.name.trim(), category: form.category.trim(), unit: form.unit.trim(),
      retailPrice: Math.round(retail), wholesalePrice: Math.round(wholesale),
      wholesaleMinQty: Math.round(Number(form.min)), lowStockAt: Math.max(0, Number(form.low) || 0),
      image: form.image.trim(), active: form.active,
    };
    try {
      setSavingProduct(true);
      if (editing === 'new') {
        await addProduct({ ...base, supplierId: targetFarmId, bulkPrice: null, megaBulkPrice: null }, Math.max(0, Number(form.opening) || 0), me.name);
        push(`${base.name} listing saved. Shared prices are centrally approved; new catalog entries need review before sale.`);
      } else if (editing) {
        const priceChanged = editing.retailPrice !== base.retailPrice;
        await updateProduct(editing.id, base);
        push(priceChanged
          ? `${base.name} was updated. Its price request is waiting for Saplaya review.`
          : `${base.name} was updated.`);
      }
      setEditing(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not save this product.'), 'bad');
    } finally {
      setSavingProduct(false);
    }
  }

  return (
    <>
      <PageHeader
        title={farmId ? 'My products' : 'All products'}
        subtitle={canEdit ? 'Manage your harvest and stock. Shared product prices are set by Saplaya; submit price requests for review.' : farmId ? 'See what is in stock and add more when a harvest arrives. Shared prices are approved centrally.' : 'Every farm’s listings and stock. Shared customer prices are centrally approved.'}
        actions={canEdit ? <Button icon={<Plus size={20} />} onClick={() => openForm('new')}>Add product</Button> : undefined}
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="relative">
          <Search size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className="pl-12" aria-label="Search products" />
        </div>
        {!farmId && (
          <div className="sm:w-60">
            <Select value={farm} onChange={(e) => setFarm(e.target.value)} aria-label="Filter by farm">
              <option value="all">All farms</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        )}
      </div>

      {canStock && (
        <section className="mb-7 rounded-[1.75rem] border border-line bg-white p-5 shadow-soft sm:p-6">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-extrabold">Browse approved products</h2>
              <p className="mt-1 text-[15px] text-ink-mute">Choose an approved shared product to add it to this farm. Existing listings are reused instead of duplicated.</p>
            </div>
            <Field label="Opening stock quantity">
              <Input type="number" min="0.01" max="10000" step="any" value={stockQuantity} onChange={(event) => setStockQuantity(event.target.value)} />
            </Field>
            {!farmId && (
              <div className="w-full sm:w-64">
                <Field label="Farm to stock">
                  <Select value={stockFarmId} onChange={(event) => setStockFarmId(event.target.value)} aria-label="Choose a farm for shared catalog stock">
                    <option value="">Choose an active farm</option>
                    {activeFarms.map((supplier: Supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                  </Select>
                </Field>
              </div>
            )}
          </div>
          {!stockTargetFarmId ? (
            <p className="rounded-2xl bg-milk p-4 text-ink-soft">Add or activate a farm before stocking shared products.</p>
          ) : stockCatalogLoading && !stockCatalog ? (
            <p role="status" className="p-4 text-center text-ink-mute">Loading shared products…</p>
          ) : visibleCatalog.length === 0 ? (
            <p className="rounded-2xl bg-milk p-4 text-ink-soft">{q ? 'No shared products match your search.' : 'The shared catalog is empty.'}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleCatalog.map((item) => {
                const listing = listingByCatalog.get(item.id)
                  ?? listingByCatalog.get(`name:${item.name.trim().toLowerCase()}`);
                const stocked = Number(listing?.stock ?? 0) > 0;
                const available = stocked && listing?.active === true && item.price_approved;
                return (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-3">
                    <SmartImage src={item.image_url ?? ''} alt={item.name} className="h-14 w-14 shrink-0 rounded-xl text-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{item.name}</p>
                      <p className="text-sm text-ink-mute">{item.category} · {formatPrice(item.retail_price)}/{item.unit}</p>
                      {stocked && <p className="text-xs font-bold text-leaf-deep">Already stocked: {formatNum(Number(listing?.stock))} {item.unit}</p>}
                      {stocked && !available && <p className="text-xs font-bold text-[#8A5A00]">Hidden from the shop</p>}
                    </div>
                    {available ? (
                      <span className="shrink-0 rounded-full bg-leaf-soft px-3 py-1.5 text-xs font-extrabold text-leaf-deep">Stocked</span>
                    ) : stocked && item.price_approved ? (
                      <Button size="sm" variant="soft" className="min-h-10" disabled={stockCatalogBusyId === item.id || stockCatalogLoading} onClick={() => { void publishSharedProduct(item); }}>
                        {stockCatalogBusyId === item.id ? 'Saving…' : 'Show in shop'}
                      </Button>
                    ) : !item.price_approved ? (
                      <Button size="sm" variant="soft" className="min-h-10" disabled>Price review</Button>
                    ) : (
                      <Button size="sm" variant="soft" className="min-h-10" disabled={stockCatalogBusyId === item.id || stockCatalogLoading} onClick={() => { void addSharedStock(item); }}>
                        {stockCatalogBusyId === item.id ? 'Adding…' : 'Add stock'}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {pendingApproval.length > 0 && (
        <section className="mb-7 rounded-[1.75rem] border border-sun/50 bg-sun-soft p-5 shadow-soft sm:p-6" aria-labelledby="pending-approval-title">
          <div className="mb-4">
            <h2 id="pending-approval-title" className="font-display text-xl font-extrabold">Waiting for approval · {pendingApproval.length}</h2>
            <p className="mt-1 text-[15px] text-ink-soft">These listings are kept separate and won’t appear in the shop until their shared catalog product is approved.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {pendingApproval.map((product) => (
              <li key={product.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sun/50 bg-white p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <SmartImage src={product.image} alt={product.name} className="h-14 w-14 shrink-0 rounded-xl text-xl" />
                  <div className="min-w-0">
                    <p className="truncate font-bold">{product.name}</p>
                    <p className="text-sm text-ink-mute">{product.category} · {formatNum(product.stock)} {product.unit}</p>
                    {!farmId && <p className="truncate text-xs text-ink-mute">{farmName.get(product.supplierId)}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="shrink-0 rounded-full bg-sun-soft px-3 py-1.5 text-xs font-extrabold text-sun-deep">Pending</span>
                  {canEdit && (
                    <Button size="sm" variant="danger" className="min-h-10" icon={<Trash2 size={17} />} onClick={() => setRemovingProduct(product)}>
                      Remove
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {approvedListings.length === 0 ? (
        <EmptyState
          icon={<PackagePlus size={36} />}
          title={pendingApproval.length ? 'No catalog-approved products yet' : 'No products yet'}
          hint={pendingApproval.length ? 'Pending listings are shown above. Approved products will appear here.' : canEdit ? 'Browse the approved catalog or add a new product for review.' : 'Nothing matches your search.'}
          action={canEdit ? <Button onClick={() => openForm('new')} icon={<Plus size={20} />}>Add product</Button> : undefined}
        />
      ) : (
        <section aria-labelledby="approved-listings-title">
          <h2 id="approved-listings-title" className="mb-4 font-display text-xl font-extrabold">Farm listings · {approvedListings.length}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {approvedListings.map((p, i) => {
            const low = isLow(p);
            const ratio = Math.min(1, p.stock / Math.max(1, p.lowStockAt * 3));
            return (
              <motion.article key={p.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.035 }} className={cn('overflow-hidden rounded-[1.75rem] border border-line bg-white shadow-soft', !p.active && 'opacity-75')}>
                <div className="relative">
                  <SmartImage src={p.image} alt={p.name} className="aspect-[16/10] w-full text-5xl" />
                  {!p.active && <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-ink/80 px-3 py-1 text-sm font-bold text-white"><EyeOff size={15} /> Hidden from shop</span>}
                  {low && p.active && <span className="absolute left-3 top-3 rounded-full bg-sun px-3 py-1 text-sm font-extrabold text-ink">Running low</span>}
                </div>
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-xl font-extrabold">{p.name}</h3>
                      <p className="text-sm text-ink-mute">{p.category}{!farmId && ` · ${farmName.get(p.supplierId)}`}</p>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
                    <div className="rounded-2xl bg-leaf-soft p-3">
                      <dt className="text-xs font-semibold text-leaf-deep">Shop price</dt>
                      <dd className="font-extrabold text-leaf-deep">{formatPrice(p.retailPrice)}<span className="text-xs font-medium">/{p.unit}</span></dd>
                    </div>
                    <div className="rounded-2xl bg-sun-soft p-3">
                      <dt className="text-xs font-semibold text-[#8A5A00]">Bulk price (min {p.wholesaleMinQty})</dt>
                      <dd className="font-extrabold text-[#6B4A12]">{formatPrice(p.wholesalePrice)}<span className="text-xs font-medium">/{p.unit}</span></dd>
                    </div>
                  </dl>
                  {(p.bulkPrice !== null || p.megaBulkPrice !== null) && (
                    <dl className="mt-3 grid grid-cols-1 gap-3 rounded-2xl min-[400px]:grid-cols-2 border border-dashed border-leaf/40 bg-leaf-soft/40 p-3">
                      <div>
                        <dt className="text-xs font-semibold text-leaf-deep">Confidential bulk price</dt>
                        <dd className="font-extrabold text-leaf-deep">{p.bulkPrice === null ? 'Not configured' : `${formatPrice(p.bulkPrice)}/${p.unit}`}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-leaf-deep">Confidential mega-bulk price</dt>
                        <dd className="font-extrabold text-leaf-deep">{p.megaBulkPrice === null ? 'Not configured' : `${formatPrice(p.megaBulkPrice)}/${p.unit}`}</dd>
                      </div>
                    </dl>
                  )}
                  <div className="mt-4">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-semibold text-ink-mute">In stock</span>
                      <span className={cn('font-extrabold', low ? 'text-[#C62828]' : 'text-ink')}>{formatNum(p.stock)} {p.unit}</span>
                    </div>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(4, ratio * 100)}%` }} transition={{ duration: 0.8 }} className="h-full rounded-full" style={{ backgroundColor: low ? '#FFB300' : '#4CAF50' }} />
                    </div>
                  </div>
                  {(canEdit || canStock || canManageRecords) && (
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                      {canStock && <Button size="sm" variant="soft" className="min-h-10 flex-1" icon={<PackagePlus size={17} />} onClick={() => setRestockId(p.id)}>Add stock</Button>}
                      {canEdit && <Button size="sm" variant="ghost" className="min-h-10 flex-1" icon={<Pencil size={17} />} onClick={() => openForm(p)}>Edit</Button>}
                      {canManageRecords && (
                        <>
                          <Button
                            size="sm"
                            variant="soft"
                            className="min-h-10"
                            icon={<GitMerge size={17} />}
                            onClick={() => {
                              setMergeSource(p);
                              setMergeTargetId('');
                            }}
                          >
                            Merge
                          </Button>
                        </>
                      )}
                      {canEdit && <Button size="sm" variant="danger" className="min-h-10" icon={<Trash2 size={17} />} onClick={() => setRemovingProduct(p)}>Remove</Button>}
                    </div>
                  )}
                </div>
              </motion.article>
            );
          })}
          </div>
        </section>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add a product' : 'Edit product'} wide>
        <div className="space-y-4">
          {editing === 'new' && !farmId && (
            <Field label="Farm" error={errors.supplierId}>
              <Select value={form.supplierId} onChange={(event) => setForm((current) => ({ ...current, supplierId: event.target.value }))}>
                <option value="">Choose a farm</option>
                {activeFarms.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Product name" error={errors.name}><Input value={form.name} onChange={set('name')} placeholder="Enter the product name" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" error={errors.category}>
              <div className="space-y-2">
                <Select
                  value={categoryOptions.includes(form.category) ? form.category : CUSTOM_OPTION}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value === CUSTOM_OPTION ? '' : e.target.value }))}
                >
                  {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value={CUSTOM_OPTION}>Custom type…</option>
                </Select>
                {!categoryOptions.includes(form.category) && (
                  <Input value={form.category} placeholder="Enter a custom type" onChange={set('category')} />
                )}
              </div>
            </Field>
            <Field label="Sold by" error={errors.unit}>
              <div className="space-y-2">
                <Select
                  value={unitOptions.includes(form.unit) ? form.unit : CUSTOM_OPTION}
                  onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value === CUSTOM_OPTION ? '' : e.target.value }))}
                >
                  {unitOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value={CUSTOM_OPTION}>Custom unit…</option>
                </Select>
                {!unitOptions.includes(form.unit) && (
                  <Input value={form.unit} placeholder="Enter a custom unit (e.g. litre)" onChange={set('unit')} />
                )}
              </div>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Suggested retail price" error={errors.retail} hint="Enter the selected currency. Shared customer prices require owner approval.">
              <CurrencyInput inputMode="decimal" min="0" value={form.retail} onValueChange={(value) => setForm((current) => ({ ...current, retail: value }))} />
            </Field>
            <Field label={`Calculated wholesale · ${pricingPercentages.wholesale}% of retail (display estimate)`}>
              <Input value={form.retail ? formatPrice(tierPrices(Number(form.retail), pricingPercentages).wholesale) : 'Enter a retail price'} readOnly />
            </Field>
          </div>
          <div className="grid gap-3 rounded-2xl bg-leaf-soft p-4 text-sm sm:grid-cols-2">
            <p className="font-semibold text-leaf-deep">Bulk · {pricingPercentages.bulk}%: {form.retail ? formatPrice(tierPrices(Number(form.retail), pricingPercentages).bulk) : '—'}</p>
            <p className="font-semibold text-leaf-deep">Mega-bulk · {pricingPercentages.mega_bulk}%: {form.retail ? formatPrice(tierPrices(Number(form.retail), pricingPercentages).mega_bulk) : '—'}</p>
            <p className="text-ink-soft sm:col-span-2">The owner controls these percentages. Displayed tier prices are estimates; the base TZS tiers are calculated from retail and submitted for approval together.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Smallest bulk order" error={errors.min}><Input type="number" inputMode="numeric" value={form.min} onChange={set('min')} /></Field>
            <Field label="Warn me when stock falls to" hint="You get a Running low alert"><Input type="number" inputMode="numeric" value={form.low} onChange={set('low')} /></Field>
          </div>
          {editing === 'new' && <Field label="Stock you have now" hint="You can add more later with Add stock"><Input type="number" inputMode="decimal" value={form.opening} onChange={set('opening')} /></Field>}
          <div className="rounded-2xl border border-line p-4">
            <Field label="Product photo (optional)" hint="Upload a JPG, PNG, WebP or HEIC photo, or paste a photo link.">
              <Input value={form.image} onChange={set('image')} placeholder="https://" />
            </Field>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-leaf-soft px-4 py-2 font-bold text-leaf-deep hover:bg-[#d7ecd9]">
                <ImagePlus size={18} />
                <span>{uploadingProductPhoto ? 'Uploading…' : form.image ? 'Change photo' : 'Upload photo'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="sr-only"
                  disabled={uploadingProductPhoto}
                  onChange={(event) => {
                    void uploadProductPhoto(event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              {form.image && (
                <Button variant="ghost" disabled={uploadingProductPhoto} onClick={() => setForm((current) => ({ ...current, image: '' }))}>
                  Remove photo
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs text-ink-mute">Maximum 5 MB. On supported phones this opens the camera or photo library.</p>
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-milk p-4">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} className="h-6 w-6 accent-[#2E7D32]" />
            <span className="font-semibold">Show this product in the Saplaya shop</span>
          </label>
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button variant="ghost" disabled={savingProduct} onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={!pricingPolicyReady || savingProduct} onClick={() => { void save(); }}>{savingProduct ? 'Saving…' : editing === 'new' ? 'Add product' : 'Save changes'}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={mergeSource !== null} onClose={() => { if (!productActionBusy) setMergeSource(null); }} title={`Merge product${mergeSource ? ` · ${mergeSource.name}` : ''}`}>
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            Products can only be merged within the same farm. Available stock moves to the chosen listing; order and inventory history remains attached to the original product. Complete or cancel its open orders first.
          </p>
          <Field label="Keep this listing">
            <Select value={mergeTargetId} onChange={(event) => setMergeTargetId(event.target.value)}>
              <option value="">Choose a product</option>
              {products.filter((target) => target.supplierId === mergeSource?.supplierId && target.id !== mergeSource?.id && target.active).map((target) => (
                <option key={target.id} value={target.id}>{target.name} · {formatNum(target.stock)} {target.unit}</option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button variant="ghost" disabled={productActionBusy} onClick={() => setMergeSource(null)}>Cancel</Button>
            <Button icon={<GitMerge size={17} />} disabled={!mergeTargetId || productActionBusy} onClick={() => { void mergeFarmProductRecords(); }}>
              {productActionBusy ? 'Merging…' : 'Merge products'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={removingProduct !== null} onClose={() => { if (!productActionBusy) setRemovingProduct(null); }} title="Remove product">
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            {removingProduct?.name} at {removingProduct ? farmName.get(removingProduct.supplierId) ?? 'this farm' : 'this farm'} will be removed from the shop. If orders or inventory movements reference it, the record will be archived instead of permanently deleted.
          </p>
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button variant="ghost" disabled={productActionBusy} onClick={() => setRemovingProduct(null)}>Cancel</Button>
            <Button variant="danger" icon={<Trash2 size={17} />} disabled={productActionBusy} onClick={() => { void removeFarmProduct(); }}>
              {productActionBusy ? 'Removing…' : 'Remove product'}
            </Button>
          </div>
        </div>
      </Modal>

      <RestockModal open={restockId !== null} onClose={() => setRestockId(null)} products={products.filter((p) => p.active || p.id === restockId)} productId={restockId ?? undefined} />
    </>
  );
}


/** Cleans an uploaded photo on the server (white background, trimmed, sized); keeps the upload if that fails. */
async function preparedPhoto(publicUrl: string): Promise<{ url: string; cleaned: boolean }> {
  try {
    const prepared = await fetchAdmin<{ image_url: string }>('/admin/photos/prepare', { method: 'POST', body: JSON.stringify({ image_url: publicUrl }) });
    return { url: prepared.image_url, cleaned: true };
  } catch {
    return { url: publicUrl, cleaned: false };
  }
}
export default function ProductsPage() {
  return (
    <Guarded perm="products.view">
      <Products />
    </Guarded>
  );
}
