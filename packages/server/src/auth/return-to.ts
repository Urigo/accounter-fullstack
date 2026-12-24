/**
 * The page of the web app to open after signing in: a path on `frontendUrl`, or `/` for anything
 * that would lead to another site. Without this check a link to our own sign-in could end on a
 * page someone else controls.
 */
export function safeReturnTo(returnTo: unknown, frontendUrl: string): string {
  if (typeof returnTo !== 'string' || !returnTo.startsWith('/') || returnTo.length > 2000) {
    return '/';
  }
  // Resolved the way a browser would, which is where `//host` and `/\host` show themselves.
  if (!URL.canParse(returnTo, frontendUrl)) {
    return '/';
  }
  const url = new URL(returnTo, frontendUrl);
  return url.origin === frontendUrl ? `${url.pathname}${url.search}${url.hash}` : '/';
}
