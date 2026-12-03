/** Error pages answer with their real status code instead of 200. */
const ERROR_PAGE_STATUS: Record<string, number> = { '/401': 401, '/403': 403, '/server-error': 500 };

export function errorPageStatus(pathname: string): number | null {
  return ERROR_PAGE_STATUS[pathname.replace(/\/+$/, '') || '/'] ?? null;
}
