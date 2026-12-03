'use client';

/** Authenticated request to the API as the signed-in customer. */
export async function accountRequest<T>(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('The storefront API is not configured.');
  const response = await fetch(`${apiUrl}${path}`, {
    method: init?.method ?? (init?.body === undefined ? 'GET' : 'POST'),
    headers: { Authorization: `Bearer ${token}`, ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) {
    const error = new Error(typeof result.error === 'string' ? result.error : 'We could not complete this request.') as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return result;
}

/** Public (no account) API request. */
export async function publicRequest<T>(path: string): Promise<T> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('The storefront API is not configured.');
  const response = await fetch(`${apiUrl}${path}`, { cache: 'no-store' });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'We could not load this.');
  return result;
}
