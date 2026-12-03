import type { NextFunction, Request, Response } from 'express';

/**
 * Separate entry doors for the team API:
 *   /api/admin/*  → Saplaya staff (platform members, supplier_id = null)
 *   /api/farm/*   → farms and packers (farm-scoped members)
 * Both map onto the existing /admin/* handlers. The legacy /admin/* paths stay as an
 * un-gated alias until the admin panel and mobile app have moved over.
 */
export type Door = 'admin' | 'farm';
export type DoorRequest = Request & { door?: Door };

const PREFIXES: [string, Door][] = [['/api/admin', 'admin'], ['/api/farm', 'farm']];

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

export function membershipsForDoor<T extends { supplier_id: string | null }>(memberships: T[], door: Door | undefined): T[] {
  if (!door) return memberships;
  return memberships.filter((membership) => (door === 'admin' ? membership.supplier_id === null : membership.supplier_id !== null));
}

export function wrongDoorMessage(door: Door) {
  return door === 'admin'
    ? 'This is the Saplaya employee login. Farms and packers sign in through the Farmer portal.'
    : 'This is the Farmer portal. Saplaya staff sign in through Employee login.';
}
