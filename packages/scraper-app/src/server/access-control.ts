import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * Perimeter guard for the scraper app.
 *
 * The app holds decrypted bank credentials in memory while a vault is open, so it is a
 * high-value target for any web page the user visits:
 *
 * - Binding to loopback by default keeps it off the network.
 * - Checking `Host` stops DNS rebinding: a page on `evil.example` that resolves to 127.0.0.1
 *   still sends `Host: evil.example`, which is refused.
 * - Checking `Origin` stops cross-site browser requests, including WebSocket upgrades, which
 *   are not subject to the same-origin policy.
 * - The per-process token stops other local origins (another dev server on localhost) and
 *   blind CSRF. It is readable only same-origin (`GET /api/token`, no CORS headers) and sent
 *   back as a header on API calls or as the first WebSocket message.
 */

/** Header the UI sends with every API request once it holds the server token. */
export const TOKEN_HEADER = 'x-scraper-token';

/** Same-origin endpoint that hands the token to the UI; Host and Origin are still checked. */
export const TOKEN_PATH = '/api/token';

/** Listens only on this machine unless `HOST` explicitly overrides it. */
export const DEFAULT_HOST = '127.0.0.1';

/** WebSocket close code for a connection that did not authenticate. */
export const WS_UNAUTHORIZED_CLOSE_CODE = 4401;

export type AccessPolicy = {
  /** Secret for this server process. */
  token: string;
  /** Normalized hostnames accepted in `Host`/`Origin` in addition to the loopback names. */
  allowedHosts: ReadonlySet<string>;
};

let serverToken: string | null = null;

/** The token for this server process: random, generated once from the OS CSPRNG. */
export function getServerToken(): string {
  serverToken ??= randomBytes(32).toString('base64url');
  return serverToken;
}

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1']);
const WILDCARD_BIND_HOSTS: ReadonlySet<string> = new Set(['0.0.0.0', '::', '']);

/** Lowercase, bracket-free, trailing-dot-free host form used for every comparison. */
export function normalizeHostname(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, '$1')
    .replace(/\.$/, '');
}

/** Hostnames only (no scheme, no port) from an `ALLOWED_HOSTS` entry. */
function normalizeAllowedEntry(raw: string): string {
  let value = raw.trim();
  if (!value) return '';
  if (value.includes('://')) {
    try {
      return normalizeHostname(new URL(value).hostname);
    } catch {
      return '';
    }
  }
  // Accept `host:port` and `[ipv6]:port` as well as a bare hostname; bare `::1` is left alone.
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed) return normalizeHostname(bracketed[1]!);
  const colons = value.split(':').length - 1;
  if (colons === 1) value = value.slice(0, value.indexOf(':'));
  return normalizeHostname(value);
}

/** Whether `host` is a loopback address suitable for binding without exposing the app. */
export function isLoopbackBindHost(host: string): boolean {
  const normalized = normalizeHostname(host);
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)
  );
}

/**
 * Hostnames accepted in `Host`/`Origin`: loopback names are always allowed (that is where the
 * app listens), plus every entry of `ALLOWED_HOSTS`, plus a specific non-wildcard bind address.
 *
 * A wildcard bind (`0.0.0.0`, `::`) does not add anything: serving on the LAN via a real
 * address or hostname requires naming it in `ALLOWED_HOSTS`, so exposure is deliberate rather
 * than accidental.
 */
export function resolveAllowedHosts(options: {
  bindHost: string;
  allowedHosts?: string | undefined;
}): Set<string> {
  const hosts = new Set<string>();
  for (const raw of (options.allowedHosts ?? '').split(',')) {
    const host = normalizeAllowedEntry(raw);
    if (host) hosts.add(host);
  }
  const bindHost = normalizeHostname(options.bindHost);
  if (!WILDCARD_BIND_HOSTS.has(bindHost)) hosts.add(bindHost);
  return hosts;
}

/** The listen address: loopback unless `HOST` explicitly names another interface. */
export function resolveBindHost(env: NodeJS.ProcessEnv = process.env): string {
  return env['HOST']?.trim() || DEFAULT_HOST;
}

/** Policy from the environment: `HOST` (listen address, default loopback) and `ALLOWED_HOSTS`. */
export function createAccessPolicy(env: NodeJS.ProcessEnv = process.env): AccessPolicy {
  const bindHost = resolveBindHost(env);
  return {
    token: getServerToken(),
    allowedHosts: resolveAllowedHosts({ bindHost, allowedHosts: env['ALLOWED_HOSTS'] }),
  };
}

function isAllowedHostname(hostname: string, policy: AccessPolicy): boolean {
  const normalized = normalizeHostname(hostname);
  return LOOPBACK_HOSTNAMES.has(normalized) || policy.allowedHosts.has(normalized);
}

/** Hostname from a `Host` header, or null when it is missing or not a plain `host[:port]`. */
export function hostnameFromHostHeader(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  // Reject paths, userinfo, whitespace and similar: a Host header is only an authority.
  if (/[\s/?#@\\]/.test(hostHeader)) return null;
  try {
    return normalizeHostname(new URL(`http://${hostHeader}`).hostname);
  } catch {
    return null;
  }
}

/** Hostname of an `Origin` header, or null when absent, unparseable, or the opaque `"null"`. */
export function hostnameFromOriginHeader(origin: string | undefined): string | null {
  if (!origin || origin === 'null') return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return normalizeHostname(url.hostname);
  } catch {
    return null;
  }
}

export type PerimeterCheck =
  { ok: true } | { ok: false; error: 'forbidden-host' | 'forbidden-origin' };

/**
 * Checks `Host`, and `Origin` when present, against the policy. Shared by HTTP requests and
 * WebSocket upgrades (the upgrade goes through the same header rules as any other request).
 */
export function checkHostAndOrigin(
  headers: { host?: string | undefined; origin?: string | undefined },
  policy: AccessPolicy,
): PerimeterCheck {
  const host = hostnameFromHostHeader(headers.host);
  if (!host || !isAllowedHostname(host, policy)) {
    return { ok: false, error: 'forbidden-host' };
  }
  if (headers.origin !== undefined) {
    const originHost = hostnameFromOriginHeader(headers.origin);
    if (!originHost || !isAllowedHostname(originHost, policy)) {
      return { ok: false, error: 'forbidden-origin' };
    }
  }
  return { ok: true };
}

/** Constant-time token comparison; hashing first keeps it independent of input length. */
export function tokensMatch(provided: string | undefined, expected: string): boolean {
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function tokenFromRequest(req: FastifyRequest): string | undefined {
  const header = req.headers[TOKEN_HEADER];
  return Array.isArray(header) ? header[0] : header;
}

function pathnameOf(url: string): string {
  const query = url.indexOf('?');
  const raw = query === -1 ? url : url.slice(0, query);
  // Decode so an encoded `/api` cannot slip past the token check and still reach a route.
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Installs the perimeter guard on every request:
 *
 * - `Host` must name a loopback or explicitly allowed host.
 * - A present `Origin` must be an allowed host too (loopback origins on any port are allowed
 *   because the dev UI runs on Vite's port and proxies to this server).
 * - Every `/api/*` route except `TOKEN_PATH` requires the process token in `X-Scraper-Token`.
 *
 * `/ws` is covered here for Host/Origin; its token is verified on the first socket message,
 * because browsers cannot attach custom headers to a WebSocket handshake.
 */
export function registerRequestGuard(app: FastifyInstance, policy: AccessPolicy): void {
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    const perimeter = checkHostAndOrigin(req.headers, policy);
    if (!perimeter.ok) {
      return reply.status(403).send({ error: perimeter.error });
    }
    const path = pathnameOf(req.url);
    const isApi = path === '/api' || path.startsWith('/api/');
    if (isApi && path !== TOKEN_PATH && !tokensMatch(tokenFromRequest(req), policy.token)) {
      return reply.status(401).send({ error: 'unauthorized' });
    }
  });
}
