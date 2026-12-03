/** Badge text for counters in the top bar: '' when empty, '9+' above nine. */
export function badgeCount(count: number) {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 9 ? '9+' : String(Math.floor(count));
}

/** Initials for an avatar placeholder. */
export function initialsFor(profile: { full_name?: string | null; phone?: string | null; email?: string | null } | null) {
  const name = profile?.full_name?.trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  const fallback = profile?.email ?? profile?.phone ?? '';
  return fallback.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
}
