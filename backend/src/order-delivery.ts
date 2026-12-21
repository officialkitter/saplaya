import { validPin } from './geo.js';

export type OperationalOrder = {
  contact_name?: string | null;
  contact_phone?: string | null;
  recipient_name?: string | null;
  recipient_phone?: string | null;
  delivery_address?: string | null;
  dest_lat?: number | string | null;
  dest_lng?: number | string | null;
};

export function orderDeliveryDetails(
  order: OperationalOrder | undefined,
  buyer: { name?: string | null; phone?: string | null },
  paymentContact: { name?: string | null; phone?: string | null },
  options: {
    mayViewBuyerContact: boolean;
    supplierScoped: boolean;
    /**
     * Farm accounts only: false for anyone who is not the driver carrying this order right now.
     * They see a first name and a rough area (enough to pack and plan), never a phone, the full
     * address or the map pin.
     */
    deliveryAccess?: boolean;
  },
) {
  const fullName = order?.recipient_name || order?.contact_name || paymentContact.name || buyer.name || 'Customer';
  if (options.supplierScoped && options.deliveryAccess === false) {
    return {
      customer_name: fullName.split(/\s+/)[0],
      customer_phone: '',
      recipient: null,
      delivery_address: null,
      destination: null,
      area: roughArea(order?.delivery_address) ?? 'Shared with the driver',
    };
  }
  const deliveryAddress = typeof order?.delivery_address === 'string' && order.delivery_address.trim()
    ? order.delivery_address.trim()
    : null;
  const hasCoordinates = order?.dest_lat != null && order.dest_lng != null;

  return {
    customer_name: options.supplierScoped ? fullName.split(/\s+/)[0] : fullName,
    customer_phone: options.mayViewBuyerContact
      ? order?.recipient_phone || order?.contact_phone || paymentContact.phone || buyer.phone || ''
      : order?.recipient_phone || '',
    recipient: order?.recipient_name || order?.recipient_phone ? {
      name: order.recipient_name ?? '',
      phone: order.recipient_phone ?? '',
    } : null,
    delivery_address: deliveryAddress,
    /** The customer's map pin from checkout, for directions; null when they gave none. */
    destination: validPin(order?.dest_lat, order?.dest_lng),
    area: deliveryAddress ?? (hasCoordinates
      ? `${Number(order.dest_lat).toFixed(4)}, ${Number(order.dest_lng).toFixed(4)}`
      : 'Delivery location'),
  };
}

/**
 * The neighbourhood and town of an address, without the house or street: the last two parts of
 * "Plot 12, Mikocheni B, Dar es Salaam", or nothing for a one-part address (it may be the house).
 */
export function roughArea(address: string | null | undefined): string | null {
  const parts = (address ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  return parts.slice(-2).join(', ');
}
