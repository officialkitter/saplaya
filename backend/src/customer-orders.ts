import type { SupabaseClient } from '@supabase/supabase-js';

type OrderItemRow = { unit?: string | null; products?: { unit?: string } | null };

export async function customerOrders(db: SupabaseClient, customerId: string) {
  if (!customerId) throw new Error('A verified customer identity is required.');
  const result = await db.from('orders')
    .select('id, mode, status, subtotal, delivery_fee, discount, promo_code, created_at, delivery_window, requested_delivery_at, payment_method, recipient_name, recipient_phone, delivery_address, order_items(product_id, qty, unit_price, unit, products(name, unit, image_url))')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (result.error || !result.data) return result;
  // Show each line in the unit it was sold in, even if the listing's unit changed later.
  for (const order of result.data as { order_items?: OrderItemRow[] }[]) {
    for (const item of order.order_items ?? []) {
      if (item.unit && item.products) item.products = { ...item.products, unit: item.unit };
    }
  }
  return result;
}
