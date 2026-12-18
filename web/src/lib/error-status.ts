/** Error pages answer with their real status code instead of 200. */
const ERROR_PAGE_STATUS: Record<string, number> = {
  '/400': 400, '/401': 401, '/402': 402, '/403': 403, '/408': 408, '/429': 429,
  '/500': 500, '/502': 502, '/503': 503, '/504': 504, '/server-error': 500,
};

export function errorPageStatus(pathname: string): number | null {
  return ERROR_PAGE_STATUS[pathname.replace(/\/+$/, '') || '/'] ?? null;
}
