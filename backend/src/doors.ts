import type { NextFunction, Request, Response } from 'express';

/**
 * Separate entry doors for the team API:
 *   /api/admin/*   → Saplaya staff (platform members, supplier_id = null)
 *   /api/farm/*    → farms and packers (Farm to door sellers)
 *   /api/vendor/*  → market vendors (Market to door sellers)
 * All map onto the existing /admin/* handlers. The legacy /admin/* paths stay as an
 * un-gated alias until the admin panel and mobile app have moved over.
 */
export type Door = 'admin' | 'farm' | 'vendor';
export type SellerChannel = 'farm' | 'market';
export type DoorRequest = Request & { door?: Door };

const PREFIXES: [string, Door][] = [['/api/admin', 'admin'], ['/api/farm', 'farm'], ['/api/vendor', 'vendor']];

export function doorRewrite(req: DoorRequest, _res: Response, next: NextFunction) {
  for (const [prefix, door] of PREFIXES) {
    if (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`)) {
      req.door = door;
      req.url = `/admin${req.url.slice(prefix.length)}`;
      break;
    }
  }
  next();
}

/**
 * Keeps the memberships that may use this door. Seller doors also check the seller's channel:
 * farms use the Farmer portal and market vendors the Vendor portal. A seller whose channel is
 * unknown is treated as a farm, which is what every seller was before vendors existed.
 */
export function membershipsForDoor<T extends { supplier_id: string | null }>(
  memberships: T[],
  door: Door | undefined,
  channelOf: (supplierId: string) => SellerChannel | undefined = () => undefined,
): T[] {
  if (!door) return memberships;
  return memberships.filter((membership) => {
    if (door === 'admin') return membership.supplier_id === null;
    if (membership.supplier_id === null) return false;
    const channel = channelOf(membership.supplier_id) ?? 'farm';
    return door === 'vendor' ? channel === 'market' : channel === 'farm';
  });
}

export function wrongDoorMessage(door: Door) {
  if (door === 'admin') return 'This is the Saplaya employee login. Farms sign in through the Farmer portal and market vendors through the Vendor portal.';
  if (door === 'vendor') return 'This is the Vendor portal for market sellers. Farms sign in through the Farmer portal and Saplaya staff through Employee login.';
  return 'This is the Farmer portal. Market vendors sign in through the Vendor portal and Saplaya staff through Employee login.';
}
