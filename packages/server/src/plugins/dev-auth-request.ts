/**
 * Which requests may use `X-Dev-Auth` (honoured only with `ALLOW_DEV_AUTH=1`).
 *
 * Under dev auth a business user's id is the whole credential, and some of those ids can be
 * computed from the repo (the demo users, tenants from early versions of `yarn local:tenant`).
 * Listening on 127.0.0.1 keeps other machines out, but not a web page open in the developer's
 * browser: CORS echoes any origin and allows any requested header (`./cors.ts`), so a page on
 * another site can send `X-Dev-Auth` and read the answer, and a DNS-rebound page reaches the
 * server under its own host name. So a request that carries the header is honoured only when:
 *
 * - its host (the `Host` header, which `request.url` is built from) is a loopback name, which a
 *   DNS-rebound page cannot send; and
 * - its `Origin`, when there is one, is on a loopback host. Browsers send `Origin` on every
 *   cross-site request; the web app in development is served from `localhost` (any port).
 *   Non-browser clients (scripts, the MCP server) send none.
 */

/** `localhost`, `127.0.0.0/8` or `::1`, as `new URL(...).hostname` spells them. */
export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Why a request carrying `X-Dev-Auth` must be refused, or `null` when it may be honoured. */
export function devAuthRequestRefusal(request: Pick<Request, 'url' | 'headers'>): string | null {
  const host = hostnameOf(request.url);
  if (host === null || !isLoopbackHostname(host)) {
    return `X-Dev-Auth is accepted only on a loopback host (localhost, 127.0.0.1, ::1); this request was for "${host ?? request.url}".`;
  }
  const origin = request.headers.get('origin');
  if (origin !== null) {
    const originHost = hostnameOf(origin);
    if (originHost === null || !isLoopbackHostname(originHost)) {
      return `X-Dev-Auth is accepted only from pages on a loopback host; this request came from origin "${origin}".`;
    }
  }
  return null;
}
