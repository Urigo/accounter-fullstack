import { isIP } from 'node:net';

/** Where a request came from, for the sign-in history and for rate limits. */
export type ClientInfo = { ipAddress: string | null; userAgent: string | null };

/** Yoga's server context under Node: the raw request it was called with. */
type NodeServerContext = { req?: { socket?: { remoteAddress?: string } } };

/**
 * Cloudflare overwrites `cf-connecting-ip`, so behind it the address cannot be faked. The first
 * entry of `x-forwarded-for` can be: treat an address as a hint, never as proof of who is calling.
 */
export function clientInfoOf(request: Request, serverContext: unknown): ClientInfo {
  const candidates = [
    request.headers.get('cf-connecting-ip'),
    request.headers.get('x-forwarded-for')?.split(',')[0],
    (serverContext as NodeServerContext | undefined)?.req?.socket?.remoteAddress,
  ];
  const ipAddress = candidates.map(candidate => candidate?.trim()).find(ip => ip && isIP(ip));
  return {
    ipAddress: ipAddress ?? null,
    userAgent: request.headers.get('user-agent')?.slice(0, 400) || null,
  };
}
