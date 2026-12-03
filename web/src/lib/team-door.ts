export type TeamDoor = 'farm' | 'admin';

export const DOOR_LOGIN: Record<TeamDoor, string> = { farm: '/farmers/login', admin: '/staff/login' };
const DOOR_KEY = 'saplaya.team.door';

/** A farm member has a supplier; Saplaya staff do not. */
export function memberMatchesDoor(member: { supplierId: string | null }, door: TeamDoor) {
  return door === 'admin' ? member.supplierId === null : member.supplierId !== null;
}

export function wrongDoorMessage(door: TeamDoor) {
  return door === 'admin'
    ? 'This is the Saplaya employee login. Farms and packers sign in through the Farmer portal.'
    : 'This is the Farmer portal. Saplaya staff sign in through Employee login.';
}

export function rememberDoor(door: TeamDoor) {
  try { window.localStorage.setItem(DOOR_KEY, door); } catch { /* storage unavailable */ }
}

/** Where to send a signed-out team member: the door they last used, else the chooser. */
export function teamLoginHref() {
  try {
    const door = window.localStorage.getItem(DOOR_KEY);
    if (door === 'farm' || door === 'admin') return DOOR_LOGIN[door];
  } catch { /* storage unavailable */ }
  return '/login';
}
