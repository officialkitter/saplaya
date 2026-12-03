import { createClient } from '@supabase/supabase-js';
import { safeHttpErrorMessage, serverErrorMessage, UserFacingError } from './user-facing-error';
import { guestSessionStorage } from './shared-cookies';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let customerClient: ReturnType<typeof createClient> | undefined;

export class StorefrontRequestError extends UserFacingError {
  constructor(readonly status: number, message: string = safeHttpErrorMessage(status)) {
    super(message);
  }
}

function getCustomerClient() {
  if (!supabaseUrl || !publishableKey) {
    throw new Error('Configure the public Supabase URL and publishable key for guest checkout.');
  }
  customerClient ??= createClient(supabaseUrl, publishableKey, {
    auth: {
      storageKey: 'saplaya-storefront-customer',
      // Shared .saplaya.org cookie so the same guest is recognised on www and app.
      ...(typeof window !== 'undefined' ? { storage: guestSessionStorage } : {}),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return customerClient;
}

export async function getStorefrontCustomerToken() {
  const client = getCustomerClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (data.session) return data.session.access_token;
  const result = await client.auth.signInAnonymously();
  if (result.error) throw new Error('Guest checkout could not start. Please try again.');
  if (!result.data.session) throw new Error('Guest checkout could not create a customer session.');
  return result.data.session.access_token;
}

/** Returns the guest session's access token if one already exists, without creating one. */
export async function peekGuestToken(): Promise<string | null> {
  try {
    const { data } = await getCustomerClient().auth.getSession();
    return data.session?.user.is_anonymous ? data.session.access_token : null;
  } catch {
    return null;
  }
}

/** Forget the local guest session after it was merged into an account. */
export async function forgetGuestSession() {
  try {
    await getCustomerClient().auth.signOut({ scope: 'local' });
  } catch (error) {
    console.error('Could not clear the merged guest session:', error);
  }
}

type AccountTokenProvider = () => Promise<string | null>;
let accountTokenProvider: AccountTokenProvider | null = null;

/** Registered by the customer session: yields a signed-in customer's Firebase ID token, or null for guests. */
export function setAccountTokenProvider(provider: AccountTokenProvider | null) {
  accountTokenProvider = provider;
}

/**
 * Signed-in customers use their account token; everyone else uses the guest session.
 * Any failure in the account path falls back to guest so ordering never blocks.
 */
export async function getCheckoutToken() {
  if (accountTokenProvider) {
    try {
      const token = await accountTokenProvider();
      if (token) return token;
    } catch (error) {
      console.error('Account token unavailable; continuing as guest.', error instanceof Error ? error.message : error);
    }
  }
  return getStorefrontCustomerToken();
}

export async function storefrontRequest<T>(path: string, input?: unknown): Promise<T> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('The storefront API is not configured.');
  const token = await getCheckoutToken();
  const response = await fetch(`${apiUrl}${path}`, {
    method: input === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    cache: 'no-store',
  });
  // A proxy error page (e.g. a 502 during a deploy) is not JSON; keep the status-based message then.
  const result = await response.json().catch(() => null) as T | { error?: unknown } | null;
  if (!response.ok) {
    throw new StorefrontRequestError(response.status, serverErrorMessage(result, response.status));
  }
  if (result === null) throw new StorefrontRequestError(502);
  return result as T;
}
