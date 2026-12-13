/**
 * Whether the browser's address bar already shows this URL: true for a direct load, a reload and
 * Back/Forward, false for an in-app navigation (a link click), where the address bar still shows the
 * page being left until the loaders finish.
 *
 * A module of its own so tests, whose memory router never moves `window.location`, can stand in for it.
 */
export function isUrlShown(url: URL): boolean {
  return url.pathname + url.search === window.location.pathname + window.location.search;
}
