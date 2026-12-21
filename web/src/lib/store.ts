import { userFacingMessage } from '@/lib/user-facing-error';
import { create, type StateCreator } from 'zustand';
import { useMemo } from 'react';
import { fetchAdmin } from './supabase';
import type { AdminDataSection } from './admin-data';
import type {
  Application, Movement, OrderStatus, Product, Settings, Supplier,
  SupplierOrder, TeamMember, MemberStatus, SupplierStatus, Role,
} from './types';

interface Actions {
  logout: () => void;
  saveProfileName: (fullName: string) => Promise<void>;
  saveManagementProfile: (profile: {
    phone: string | null;
    age: number | null;
    job_title: string | null;
    bio: string | null;
    avatar_url: string | null;
  }) => Promise<void>;
  stockCatalogProduct: (catalogProductId: string, supplierId: string, qty: number) => Promise<{ already_stocked: boolean; stock: number }>;
  publishCatalogProduct: (catalogProductId: string, supplierId: string) => Promise<void>;
  setOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  removeOrderItems: (orderId: string, itemIds: string[], reason?: string) => Promise<void>;
  addOrder: (order: {
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    recipientName?: string;
    recipientPhone?: string;
    deliveryAddress?: string;
    deliveryWindow: string;
    mode: 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';
    lat?: number;
    lng?: number;
    items: { productId: string; qty: number }[];
  }) => Promise<{ order_id: string; delivery_fee: number }>;
  restock: (productId: string, qty: number, by: string) => Promise<void>;
  addProduct: (p: Omit<Product, 'id' | 'stock' | 'harvestedHoursAgo'>, openingStock: number, by: string) => Promise<void>;
  updateProduct: (id: string, patch: Partial<Omit<Product, 'id' | 'stock' | 'supplierId'>>) => Promise<void>;
  decideApplication: (id: string, decision: 'approved' | 'rejected') => Promise<string | null>;
  deleteDeclinedApplication: (id: string) => Promise<void>;
  addSupplier: (s: {
    name: string;
    countryCode: string;
    countryName: string;
    regionCode: string;
    regionName: string;
    districtCode: string | null;
    districtName: string | null;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
  }) => Promise<void>;
  setSupplierStatus: (id: string, status: SupplierStatus) => Promise<void>;
  setSupplierCoordinates: (id: string, latitude: number, longitude: number) => Promise<void>;
  setSupplierLocation: (id: string, location: {
    countryCode: string;
    countryName: string;
    regionCode: string;
    regionName: string;
    districtCode: string | null;
    districtName: string | null;
  }) => Promise<void>;
  mergeSuppliers: (sourceIds: string[], targetId: string) => Promise<void>;
  archiveSupplier: (id: string) => Promise<void>;
  mergeProduct: (sourceId: string, targetId: string) => Promise<void>;
  archiveProduct: (id: string) => Promise<boolean>;
  inviteMember: (m: {
    name: string;
    email: string;
    role: Role;
    supplierId: string | null;
    operationScopeMode?: 'global' | 'restricted';
    operationScopes?: OperationScopePatch[];
  }) => Promise<string | null>;
  updateMember: (id: string, patch: {
    name?: string;
    role?: Role;
    supplierId?: string;
    operationScopeMode?: 'global' | 'restricted';
    operationScopes?: OperationScopePatch[];
  }) => Promise<void>;
  reinviteMember: (id: string) => Promise<'invitation' | 'password_reset'>;
  setMemberStatus: (id: string, status: MemberStatus) => Promise<void>;
  saveSettings: (s: Settings) => Promise<void>;
}

export type OperationScopePatch = {
  countryCode: string;
  countryName: string;
  regionCode: string;
  regionName: string;
  districtCode: string | null;
  districtName: string | null;
};

const scopesToApi = (scopes: OperationScopePatch[]) => scopes.map((scope) => ({
  country_code: scope.countryCode,
  country_name: scope.countryName,
  region_code: scope.regionCode,
  region_name: scope.regionName,
  district_code: scope.districtCode,
  district_name: scope.districtName,
}));

export type DB = {
  suppliers: Supplier[];
  products: Product[];
  orders: SupplierOrder[];
  movements: Movement[];
  team: TeamMember[];
  applications: Application[];
  settings: Settings;
  sessionId: string | null;
} & Actions;

const createAdminStore: StateCreator<DB> = (set) => {
  const reload = async (sections?: readonly AdminDataSection[]) => {
    const { loadAdminData } = await import('./admin-data');
    set(await loadAdminData(sections));
  };

  return {
    suppliers: [],
    products: [],
    orders: [],
    movements: [],
    team: [],
    applications: [],
    settings: {
      hubName: 'Saplaya Operations Hub',
      freeRadiusKm: 5,
      midRadiusKm: 10,
      midFee: 2000,
      farFee: 4000,
      commissionPct: 8,
      wholesaleMinDefault: 10,
      tierPricePercentages: { wholesale: 70, bulk: 65, mega_bulk: 55 },
      packagePercentages: { classic: 5, premium: 12 },
      emergencyDelivery: { baseFee: 30000, perKm: 2500, perKg: 500, minFee: 35000 },
      customDelivery: { baseFee: 10000, perKm: 1000, perKg: 150, minFee: 12000 },
      deliveryOptionFees: {
        morning: 0, evening: 0,
        '12h': null, '24h': null, '48h': null, '72h': null, '7d': null, '10d': null, '14d': null,
      },
    },
    sessionId: null,

    logout: () => set({ sessionId: null }),

    deleteDeclinedApplication: async (id) => {
      await fetchAdmin(`/admin/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await reload();
    },

    saveProfileName: async (fullName) => {
      await fetchAdmin('/admin/me', {
        method: 'PATCH',
        body: JSON.stringify({ full_name: fullName }),
      });
      await reload(['team']);
    },

    saveManagementProfile: async (profile) => {
      await fetchAdmin('/admin/management/my-profile', {
        method: 'PATCH',
        body: JSON.stringify(profile),
      });
      await reload(['team']);
    },

    stockCatalogProduct: async (catalogProductId, supplierId, qty) => {
      const result = await fetchAdmin<{ already_stocked: boolean; stock: number }>(
        `/admin/catalog/${encodeURIComponent(catalogProductId)}/stock`,
        {
          method: 'POST',
          body: JSON.stringify({ supplier_id: supplierId, qty }),
        },
      );
      await reload(['products', 'movements']);
      return result;
    },

    publishCatalogProduct: async (catalogProductId, supplierId) => {
      await fetchAdmin(`/admin/catalog/${encodeURIComponent(catalogProductId)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ supplier_id: supplierId }),
      });
      await reload(['products']);
    },

    removeOrderItems: async (orderId, itemIds, reason) => {
      await fetchAdmin(`/admin/orders/${encodeURIComponent(orderId)}/items/remove`, {
        method: 'POST',
        body: JSON.stringify({ item_ids: itemIds, ...(reason ? { reason } : {}) }),
      });
      await reload(['orders', 'products', 'movements']);
    },
    setOrderStatus: async (orderId, status) => {
      await fetchAdmin(`/admin/supplier-orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await reload(['orders']);
    },

    addOrder: async (order) => {
      const result = await fetchAdmin<{ order_id: string; delivery_fee: number }>('/admin/orders', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: order.customerName,
          customer_email: order.customerEmail,
          customer_phone: order.customerPhone,
          recipient_name: order.recipientName,
          recipient_phone: order.recipientPhone,
          delivery_address: order.deliveryAddress,
          delivery_window: order.deliveryWindow,
          mode: order.mode,
          lat: order.lat,
          lng: order.lng,
          items: order.items.map((item) => ({
            product_id: item.productId,
            qty: item.qty,
          })),
        }),
      });
      await reload(['orders', 'products', 'movements']);
      return result;
    },

    restock: async (productId, qty, _by) => {
      await fetchAdmin('/admin/restock', {
        method: 'POST',
        body: JSON.stringify({ product_id: productId, qty }),
      });
      await reload(['products', 'movements']);
    },

    addProduct: async (product, openingStock, _by) => {
      await fetchAdmin('/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: product.supplierId,
          name: product.name,
          category: product.category,
          unit: product.unit,
          retail_price: product.retailPrice,
          wholesale_price: product.wholesalePrice,
          wholesale_min_qty: product.wholesaleMinQty,
          low_stock_at: product.lowStockAt,
          stock: openingStock,
          image_url: product.image || undefined,
          active: product.active,
        }),
      });
      await reload(['products', 'movements']);
    },

    updateProduct: async (id, patch) => {
      await fetchAdmin(`/admin/products/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.unit !== undefined ? { unit: patch.unit } : {}),
          ...(patch.retailPrice !== undefined ? { retail_price: patch.retailPrice } : {}),
          ...(patch.wholesalePrice !== undefined ? { wholesale_price: patch.wholesalePrice } : {}),
          ...(patch.wholesaleMinQty !== undefined ? { wholesale_min_qty: patch.wholesaleMinQty } : {}),
          ...(patch.lowStockAt !== undefined ? { low_stock_at: patch.lowStockAt } : {}),
          ...(patch.image !== undefined ? { image_url: patch.image || null } : {}),
          ...(patch.active !== undefined ? { active: patch.active } : {}),
        }),
      });
      await reload(['products']);
    },

    decideApplication: async (id, decision) => {
      const application = useDB.getState().applications.find((item) => item.id === id);
      await fetchAdmin(`/admin/applications/${encodeURIComponent(id)}/${decision === 'approved' ? 'approve' : 'reject'}`, {
        method: 'POST',
      });
      await reload();
      return decision === 'approved' ? application?.email ?? null : null;
    },

    addSupplier: async (supplier) => {
      await fetchAdmin('/admin/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: supplier.name,
          country_code: supplier.countryCode,
          country_name: supplier.countryName,
          region_code: supplier.regionCode,
          region_name: supplier.regionName,
          district_code: supplier.districtCode,
          district_name: supplier.districtName,
          contact_name: supplier.contactName,
          contact_email: supplier.contactEmail,
          contact_phone: supplier.contactPhone,
        }),
      });
      await reload(['suppliers']);
    },

    setSupplierStatus: async (id, status) => {
      await fetchAdmin(`/admin/suppliers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await reload(['suppliers']);
    },

    setSupplierCoordinates: async (id, latitude, longitude) => {
      await fetchAdmin(`/admin/suppliers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ latitude, longitude }),
      });
      await reload(['suppliers']);
    },

    setSupplierLocation: async (id, location) => {
      await fetchAdmin(`/admin/suppliers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          country_code: location.countryCode,
          country_name: location.countryName,
          region_code: location.regionCode,
          region_name: location.regionName,
          district_code: location.districtCode,
          district_name: location.districtName,
        }),
      });
      await reload(['suppliers']);
    },

    mergeSuppliers: async (sourceIds, targetId) => {
      await fetchAdmin('/admin/suppliers/merge', {
        method: 'POST',
        body: JSON.stringify({ source_supplier_ids: sourceIds, target_supplier_id: targetId }),
      });
      await reload(['suppliers', 'products', 'movements']);
    },

    archiveSupplier: async (id) => {
      await fetchAdmin(`/admin/suppliers/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await reload(['suppliers', 'products', 'movements']);
    },

    mergeProduct: async (sourceId, targetId) => {
      await fetchAdmin(`/admin/products/${encodeURIComponent(sourceId)}/merge`, {
        method: 'POST',
        body: JSON.stringify({ target_product_id: targetId }),
      });
      await reload(['products', 'movements']);
    },

    archiveProduct: async (id) => {
      const result = await fetchAdmin<{ archived: boolean }>(
        `/admin/products/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
      await reload(['products', 'movements']);
      return result.archived;
    },

    inviteMember: async (member) => {
      try {
        await fetchAdmin('/admin/team', {
          method: 'POST',
          body: JSON.stringify({
            full_name: member.name,
            email: member.email,
            role: member.role,
            ...(member.supplierId ? { supplier_id: member.supplierId } : {}),
            ...(member.operationScopeMode ? {
              operation_scope_mode: member.operationScopeMode,
              operation_scopes: scopesToApi(member.operationScopes ?? []),
            } : {}),
          }),
        });
        await reload(['team']);
        return null;
      } catch (error) {
        return userFacingMessage(error, 'Could not invite this team member. Please try again.');
      }
    },

    updateMember: async (id, patch) => {
      await fetchAdmin(`/admin/team/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(patch.name !== undefined ? { full_name: patch.name } : {}),
          ...(patch.role !== undefined ? { role: patch.role } : {}),
          ...(patch.supplierId !== undefined ? { supplier_id: patch.supplierId } : {}),
          ...(patch.operationScopeMode !== undefined ? {
            operation_scope_mode: patch.operationScopeMode,
            operation_scopes: scopesToApi(patch.operationScopes ?? []),
          } : {}),
        }),
      });
      await reload(['team']);
    },

    reinviteMember: async (id) => {
      const result = await fetchAdmin<{ ok: boolean; sent: 'invitation' | 'password_reset' }>(
        `/admin/team/${encodeURIComponent(id)}/reinvite`,
        { method: 'POST' },
      );
      await reload(['team']);
      return result.sent;
    },

    setMemberStatus: async (id, status) => {
      await fetchAdmin(`/admin/team/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await reload(['team']);
    },

    saveSettings: async (settings) => {
      await fetchAdmin('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          hub_name: settings.hubName,
          free_radius_km: settings.freeRadiusKm,
          mid_radius_km: settings.midRadiusKm,
          mid_fee: settings.midFee,
          far_fee: settings.farFee,
          commission_pct: settings.commissionPct,
          wholesale_min_default: settings.wholesaleMinDefault,
          tier_price_percentages: settings.tierPricePercentages,
          package_percentages: settings.packagePercentages,
          delivery_option_fees: settings.deliveryOptionFees,
          emergency_delivery: {
            base_fee: settings.emergencyDelivery.baseFee,
            per_km: settings.emergencyDelivery.perKm,
            per_kg: settings.emergencyDelivery.perKg,
            min_fee: settings.emergencyDelivery.minFee,
          },
          custom_delivery: {
            base_fee: settings.customDelivery.baseFee,
            per_km: settings.customDelivery.perKm,
            per_kg: settings.customDelivery.perKg,
            min_fee: settings.customDelivery.minFee,
          },
        }),
      });
      await reload(['settings']);
    },
  };
};

export const useDB = create<DB>()(createAdminStore);

interface BootState {
  ready: boolean;
  error: string | null;
  attempt: number;
  setReady: () => void;
  setError: (message: string) => void;
  retry: () => void;
}
export const useBoot = create<BootState>((set) => ({
  ready: false,
  error: null,
  attempt: 0,
  setReady: () => set({ ready: true, error: null }),
  setError: (error) => set({ ready: true, error }),
  retry: () => set((state) => ({ ready: false, error: null, attempt: state.attempt + 1 })),
}));

export function useMe(): TeamMember | null {
  const sessionId = useDB((s) => s.sessionId);
  const team = useDB((s) => s.team);
  return useMemo(() => team.find((member) => member.id === sessionId) ?? null, [team, sessionId]);
}

export function useScope() {
  const me = useMe();
  const suppliers = useDB((s) => s.suppliers);
  const products = useDB((s) => s.products);
  const orders = useDB((s) => s.orders);
  const movements = useDB((s) => s.movements);
  const team = useDB((s) => s.team);

  return useMemo(() => {
    const farmId = me?.supplierId ?? null;
    const isDriver = me?.role === 'driver';
    return {
      me,
      farmId,
      suppliers: farmId
        ? suppliers.filter((supplier) => supplier.id === farmId)
        : suppliers.filter((supplier) => !supplier.mergedIntoSupplierId),
      products: farmId ? products.filter((product) => product.supplierId === farmId) : products,
      orders: (farmId ? orders.filter((order) => order.supplierId === farmId) : orders).filter(
        (order) => !isDriver || order.status === 'packing' || order.status === 'en_route' || order.status === 'delivered'
      ),
      movements: farmId ? movements.filter((movement) => movement.supplierId === farmId) : movements,
      team: farmId ? team.filter((person) => person.supplierId === farmId) : team,
    };
  }, [me, suppliers, products, orders, movements, team]);
}

export type { SupplierOrder };

export interface Toast { id: number; text: string; tone: 'good' | 'bad' | 'info' }
interface ToastState { toasts: Toast[]; push: (text: string, tone?: Toast['tone']) => void; dismiss: (id: number) => void }
let toastId = 1;
export const useToast = create<ToastState>((set, get) => ({
  toasts: [],
  push: (text, tone = 'good') => {
    const id = toastId++;
    set((state) => ({ toasts: [...state.toasts, { id, text, tone }] }));
    setTimeout(() => get().dismiss(id), 4200);
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
