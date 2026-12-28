/**
 * The first segment of every address the app's router answers, apart from the landing page's own.
 * The host needs the list: it serves the app at these and answers 404 at anything else (see
 * `landing-head.ts`). Some exist only with one way of signing in (`src/lib/auth-mode.ts`), and are
 * listed all the same. `app-paths.test.ts` fails when a route is missing from it.
 */
export const APP_PATHS = [
  'accept-invitation',
  'account',
  'accountant-approvals',
  'admin',
  'auth',
  'bank-deposits',
  'business-trips',
  'businesses',
  'charges',
  'charts',
  'classification',
  'connect',
  'documents',
  'login',
  'me',
  'payroll',
  'pensions',
  'reports',
  'salaries',
  'securities',
  'sign-in',
  'signed-in',
  'sort-codes',
  'tags',
  'tax-categories',
  'welcome',
  'workers',
  'workflows',
] as const;

/** Whether the app answers this address. */
export function isAppPath(pathname: string): boolean {
  const first = pathname.split('/')[1] ?? '';
  return (APP_PATHS as readonly string[]).includes(first);
}

/**
 * Cloudflare Pages' `_redirects`: each address of the app is answered, in place (200, no redirect),
 * with the app's page. `/app` and not `/app.html`: Pages redirects an address that ends in `.html`.
 */
export function redirectsFile(): string {
  return APP_PATHS.map(name => `/${name} /app 200\n/${name}/* /app 200\n`).join('');
}
