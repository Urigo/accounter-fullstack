import type { IncomingMessage } from 'node:http';
import { isIP, isIPv6 } from 'node:net';

/** Where a request came from, for the sign-in history and for rate limits. */
export type ClientInfo = { ipAddress: string | null; userAgent: string | null };

/** Yoga's server context under Node: the raw request it was called with. */
type NodeServerContext = { req?: { socket?: { remoteAddress?: string } } };

/**
 * Cloudflare overwrites `cf-connecting-ip`, so behind it the address cannot be faked. The first
 * entry of `x-forwarded-for` can be: treat an address as a hint, never as proof of who is calling.
 */
function clientInfo(
  header: (name: string) => string | null | undefined,
  remoteAddress: string | undefined,
): ClientInfo {
  const candidates = [
    header('cf-connecting-ip'),
    header('x-forwarded-for')?.split(',')[0],
    remoteAddress,
  ];
  return {
    ipAddress: candidates.map(plainAddress).find(ip => ip && isIP(ip)) ?? null,
    userAgent: header('user-agent')?.slice(0, 400) || null,
  };
}

/** As the database takes an address: an IPv4 one as such, and without a network interface. */
const plainAddress = (address: string | null | undefined) =>
  address
    ?.trim()
    .replace(/%.*$/, '')
    .replace(/^::ffff:(?=\d+\.)/i, '');

export function clientInfoOf(request: Request, serverContext: unknown): ClientInfo {
  return clientInfo(
    name => request.headers.get(name),
    (serverContext as NodeServerContext | undefined)?.req?.socket?.remoteAddress,
  );
}

/** The same for a request that did not go through GraphQL Yoga. */
export function clientInfoOfNodeRequest(req: IncomingMessage): ClientInfo {
  return clientInfo(name => req.headers[name]?.toString(), req.socket.remoteAddress);
}

/**
 * What a rate limit counts a caller by. Whoever has one IPv6 address has the 2^64 that begin like
 * it, so those count as one place. So do all callers without an address.
 */
export function placeOf({ ipAddress }: ClientInfo): string {
  if (!ipAddress || !isIPv6(ipAddress)) {
    return ipAddress ?? 'unknown';
  }
  // A URL writes every address in one way, in which `::` stands for the zeros it leaves out.
  const [start, end] = new URL(`http://[${ipAddress}]`).hostname
    .slice(1, -1)
    .split('::')
    .map(part => part.split(':').filter(Boolean));
  const zeros = Array.from({ length: 8 - start.length - (end?.length ?? 0) }, () => '0');
  return `${[...start, ...zeros, ...(end ?? [])].slice(0, 4).join(':')}::/64`;
}
