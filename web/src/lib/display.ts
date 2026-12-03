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

/** Combine a dial code and a local number into E.164 (drops a trunk 0 and spaces). */
export function toE164(dial: string, local: string) {
  const digits = local.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return `+${digits.slice(1).replace(/\D/g, '')}`;
  return `${dial}${digits.replace(/^0+/, '')}`;
}

/** Friendly copy for sign-in error codes (Supabase Auth, plus older Firebase codes). */
export function authErrorMessage(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  const messages: Record<string, string> = {
    // Supabase Auth
    otp_expired: 'That code is not right or has expired. Check the SMS or request a new code.',
    invalid_credentials: 'That code is not right. Check the SMS and try again.',
    over_sms_send_rate_limit: 'Too many codes requested. Wait a minute and try again.',
    over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
    sms_send_failed: 'We could not send the SMS. Check the number and country code, then try again.',
    phone_provider_disabled: 'Phone sign-in is not available right now. Use Google or continue as guest.',
    provider_disabled: 'This sign-in method is not available right now. Use your phone number or continue as guest.',
    validation_failed: 'Check the phone number and country code.',
    signup_disabled: 'New accounts are paused right now. You can keep shopping as a guest.',
    // Firebase (kept for older clients)
    'auth/popup-closed-by-user': 'The sign-in window was closed. Try again when you are ready.',
    'auth/cancelled-popup-request': 'The sign-in window was closed. Try again when you are ready.',
    'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups or use your phone number.',
    'auth/invalid-phone-number': 'Check the phone number and country code.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/invalid-verification-code': 'That code is not right. Check the SMS and try again.',
    'auth/code-expired': 'That code has expired. Request a new one.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
    'auth/account-exists-with-different-credential': 'This email already uses another sign-in method. Use your phone number instead.',
  };
  if (messages[code]) return messages[code];
  return error instanceof Error && !code ? error.message : 'We could not sign you in. Please try again or continue as guest.';
}
