export type TeamDoor = 'farm' | 'vendor' | 'admin';

export const DOOR_LOGIN: Record<TeamDoor, string> = { farm: '/farmers/login', vendor: '/vendors/login', admin: '/staff/login' };
const DOOR_KEY = 'saplaya.team.door';

/**
 * Staff have no seller. Farms (Farm to door) and market vendors (Market to door) both have one,
 * told apart by the seller's channel; a seller without a channel is a farm.
 */
export function memberMatchesDoor(member: { supplierId: string | null; supplierChannel?: 'farm' | 'market' | null }, door: TeamDoor) {
  if (door === 'admin') return member.supplierId === null;
  if (member.supplierId === null) return false;
  const channel = member.supplierChannel ?? 'farm';
  return door === 'vendor' ? channel === 'market' : channel === 'farm';
}

export function wrongDoorMessage(door: TeamDoor) {
  if (door === 'admin') return 'This is the Saplaya employee login. Farms sign in through the Farmer portal and market vendors through the Vendor portal.';
  if (door === 'vendor') return 'This is the Vendor portal for market sellers. Farms sign in through the Farmer portal and Saplaya staff through Employee login.';
  return 'This is the Farmer portal. Market vendors sign in through the Vendor portal and Saplaya staff through Employee login.';
}

export function rememberDoor(door: TeamDoor) {
  try { window.localStorage.setItem(DOOR_KEY, door); } catch { /* storage unavailable */ }
}

/** Where to send a signed-out team member: the door they last used, else the chooser. */
export function teamLoginHref() {
  try {
    const door = window.localStorage.getItem(DOOR_KEY);
    if (door === 'farm' || door === 'vendor' || door === 'admin') return DOOR_LOGIN[door];
  } catch { /* storage unavailable */ }
  return '/login';
}
