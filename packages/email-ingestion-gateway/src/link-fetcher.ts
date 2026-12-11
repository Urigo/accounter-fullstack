import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { renderHtmlToPdf } from './html-to-pdf.js';
import type { ExtractedDocument } from './mime-extractor.js';

const MAX_FETCH_BYTES = 20 * 1024 * 1024; // align with MAX_EXTRACTED_BYTES
const FETCH_TIMEOUT_MS = 15_000;
const ALLOWED_CONTENT_TYPES = ['application/pdf', 'text/html'];

// Match href values in double quotes, single quotes, or unquoted — HTML emails use all three.
const HREF_RE = /<a\s+(?:[^>]*?\s+)?href=(?:"([^"]*)"|'([^']*)'|([^"'\s>]+))/gi;

/** Every `<a href>` value in the body, in document order. */
function hrefsInBody(body: string): string[] {
  const hrefs: string[] = [];
  for (const match of body.matchAll(HREF_RE)) {
    const urlString = match[1] ?? match[2] ?? match[3];
    if (urlString) {
      hrefs.push(urlString);
    }
  }
  return hrefs;
}

/**
 * Whether `urlString` is on the configured `internalLink`: the same host, and the same path or
 * one under it (`/invoices` matches `/invoices/123`, not `/invoices-evil/1`).
 */
export function matchesInternalLink(urlString: string, internalLink: string): boolean {
  let partial: URL;
  let full: URL;
  try {
    partial = new URL(internalLink);
    full = new URL(urlString);
  } catch {
    return false;
  }
  const prefix = partial.pathname.endsWith('/') ? partial.pathname : `${partial.pathname}/`;
  return (
    full.hostname === partial.hostname &&
    (full.pathname === partial.pathname || full.pathname.startsWith(prefix))
  );
}

/**
 * Find the first `<a href>` in the body whose URL matches the configured
 * `internalLink` host + path prefix (ported from legacy `getLinkFromBody`).
 * This host/path allowlist is the primary SSRF control — only links to the
 * configured vendor host/path are eligible to be fetched.
 */
export function getLinkFromBody(body: string, partialUrl: string): string | null {
  try {
    new URL(partialUrl);
  } catch {
    return null;
  }
  return hrefsInBody(body).find(href => matchesInternalLink(href, partialUrl)) ?? null;
}

/**
 * Click-tracking links of invoice platforms that stand in for the document link: the platform
 * answers them with a single redirect to the document. Morning (Green Invoice) sends
 * `https://api.morning.co/communication/t/...`, which redirects to
 * `https://www.greeninvoice.co.il/api/v1/documents/download?d=...`.
 *
 * Each tracker is paired with the host its redirect leads to, and is asked only for a configured
 * link on that host: a Morning tracker can never lead to another vendor's portal, so asking it
 * for one would be a wasted request (and may count as a click on the vendor's side).
 *
 * A fixed list, not configuration: these are the only hosts the gateway asks for a redirect
 * without a business having configured them, and it never reads what they return.
 *
 * Dev note: keep this list short. Once it grows past a platform or two, move it into the
 * business's email-listener config (next to `internalEmailLinks`, as a tracker link plus the
 * target host it must redirect to), so supporting a new platform is a settings change, not a
 * code change and a deploy.
 */
export const DOCUMENT_TRACKERS: readonly { link: string; targetHost: string }[] = [
  { link: 'https://api.morning.co/communication/t/', targetHost: 'www.greeninvoice.co.il' },
];

/**
 * The most tracker links asked per configured link. The sender writes the body, so this bounds
 * the requests one email can cause; a real Morning email carries one or two download links.
 */
export const MAX_TRACKER_LINKS = 3;

/**
 * Whether `urlString` is a click-tracking link of `tracker`: on its path, and on exactly its
 * origin, so the sender cannot pick another scheme or port on the platform's host.
 */
function isLinkOfTracker(urlString: string, tracker: { link: string }): boolean {
  if (!matchesInternalLink(urlString, tracker.link)) {
    return false;
  }
  try {
    return new URL(urlString).origin === new URL(tracker.link).origin;
  } catch {
    return false;
  }
}

/** Whether `urlString` is a click-tracking link on {@link DOCUMENT_TRACKERS}. */
export function isDocumentTrackerLink(urlString: string): boolean {
  return DOCUMENT_TRACKERS.some(tracker => isLinkOfTracker(urlString, tracker));
}

/** Block loopback / private / link-local IP literals (v4, v6, IPv4-mapped v6). */
export function isBlockedIp(ip: string): boolean {
  const host = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return true;
    }
  }
  // IPv6 loopback (::1), link-local (fe80::/10), and unique-local (fc00::/7).
  if (
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1) — validate the embedded v4 address.
  const mapped = host.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped && isBlockedIp(mapped[1])) {
    return true;
  }
  return false;
}

/** Block loopback / private / link-local hosts (defense-in-depth against SSRF). */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  return isBlockedIp(host);
}

/**
 * Resolve a hostname and block when any resolved address is private/loopback.
 * Defense-in-depth against a public-looking hostname that resolves to an
 * internal IP (which the static {@link isBlockedHost} string check cannot catch)
 * — the host/path allowlist in {@link getLinkFromBody} remains the primary SSRF
 * control. Fails closed: a resolution error is treated as blocked.
 *
 * NOTE: this does not pin the connection to the validated address, so a
 * determined DNS-rebinding attacker could still race the resolution. That
 * residual is bounded by the exact-host allowlist (the host must equal an
 * operator-configured vendor host, not an attacker-chosen one).
 */
export async function resolvesToBlockedAddress(hostname: string): Promise<boolean> {
  try {
    const addresses = await lookup(hostname, { all: true });
    return addresses.length === 0 || addresses.some(({ address }) => isBlockedIp(address));
  } catch {
    return true;
  }
}

/** Read a response body into a Buffer, aborting once it exceeds `maxBytes`. */
export async function readCappedBody(response: Response, maxBytes: number): Promise<Buffer | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    return null;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(Buffer.from(value));
      }
    }
  } catch {
    return null;
  }
  return Buffer.concat(chunks);
}

/** What fetching one configured internal link pattern gave; see {@link fetchInternalLink}. */
export type InternalLinkStatus =
  | 'FETCHED'
  | 'NOT_FOUND'
  | 'INVALID_URL'
  | 'BLOCKED'
  | 'FETCH_FAILED'
  | 'HTTP_ERROR'
  | 'UNSUPPORTED_CONTENT'
  | 'TOO_LARGE'
  | 'EMPTY';

export interface InternalLinkFetchResult {
  documents: ExtractedDocument[];
  status: InternalLinkStatus;
  /** HTTP status of the response, set for `HTTP_ERROR`. */
  httpStatus?: number;
}

function noDocuments(status: InternalLinkStatus, httpStatus?: number): InternalLinkFetchResult {
  return httpStatus === undefined
    ? { documents: [], status }
    : { documents: [], status, httpStatus };
}

/** Where a click-tracking link redirects to, or null when it does not answer with a redirect. */
export type ResolveRedirect = (url: URL) => Promise<string | null>;

/** The network steps of finding a document link, injectable so tests stay off the network. */
export interface InternalLinkDeps {
  resolveRedirect?: ResolveRedirect;
  /** Whether a URL may be requested at all (scheme, private hosts, resolved addresses). */
  isFetchable?: (url: URL) => Promise<boolean>;
}

/**
 * Ask a tracking link where it leads: one request with redirects off, reading only the
 * `Location` of a 3xx answer. Nothing it returns is kept.
 */
export async function resolveTrackerRedirect(url: URL): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  await response.body?.cancel().catch(() => {});
  if (response.status < 300 || response.status >= 400) {
    return null;
  }
  const location = response.headers.get('location');
  if (!location) {
    return null;
  }
  try {
    return new URL(location, url).toString();
  } catch {
    return null;
  }
}

/** A link is safe to request: http(s), not a private host, and not resolving to one. */
export async function isFetchableUrl(url: URL): Promise<boolean> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return false;
  }
  if (isBlockedHost(url.hostname)) {
    return false;
  }
  return !(await resolvesToBlockedAddress(url.hostname));
}

/**
 * The link in the body to fetch the document from for `internalLink`: one that matches it
 * directly, else where a known invoice-platform tracking link ({@link DOCUMENT_TRACKERS})
 * redirects, when that target matches it. Only trackers whose target host is the configured
 * link's host are asked, at most {@link MAX_TRACKER_LINKS} of them. The configured link stays the
 * allowlist: a tracker whose target is anywhere else is ignored.
 */
export async function findDocumentLink(
  body: string,
  internalLink: string,
  deps: InternalLinkDeps = {},
): Promise<string | null> {
  const resolveRedirect = deps.resolveRedirect ?? resolveTrackerRedirect;
  const isFetchable = deps.isFetchable ?? isFetchableUrl;
  const direct = getLinkFromBody(body, internalLink);
  if (direct) {
    return direct;
  }
  let configuredHost: string;
  try {
    configuredHost = new URL(internalLink).hostname;
  } catch {
    return null;
  }
  const applicable = DOCUMENT_TRACKERS.filter(tracker => tracker.targetHost === configuredHost);
  if (applicable.length === 0) {
    return null;
  }
  const trackerLinks = [
    ...new Set(
      hrefsInBody(body).filter(href => applicable.some(tracker => isLinkOfTracker(href, tracker))),
    ),
  ].slice(0, MAX_TRACKER_LINKS);
  for (const tracker of trackerLinks) {
    const url = new URL(tracker);
    if (!(await isFetchable(url))) {
      continue;
    }
    const target = await resolveRedirect(url);
    if (target && matchesInternalLink(target, internalLink)) {
      return target;
    }
  }
  return null;
}

/**
 * Fetch a document referenced by a configured internal link in the email body
 * (ported from legacy `innerLinkDocumentFetcher`). Some provider emails carry
 * the document only as a URL — a post-recognition treatment artifact. The URL
 * may sit behind a known invoice-platform tracking link (see {@link findDocumentLink}).
 *
 * Returns the documents together with a status that says why there are none, for
 * the treatment summary the business's email log shows (e.g. `NOT_FOUND`: no link
 * in the body matches the pattern, which is what an outdated pattern looks like).
 *
 * SSRF hardening: the host/path allowlist (via {@link getLinkFromBody}), a
 * private/loopback host block plus a resolved-IP check, http(s)-only, redirects
 * disabled, a content-type allowlist, and a streamed response size cap.
 */
export async function fetchInternalLink(
  body: string,
  internalLink: string,
  deps: InternalLinkDeps = {},
): Promise<InternalLinkFetchResult> {
  try {
    new URL(internalLink);
  } catch {
    return noDocuments('INVALID_URL');
  }

  const link = await findDocumentLink(body, internalLink, deps);
  if (!link) {
    return noDocuments('NOT_FOUND');
  }

  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return noDocuments('INVALID_URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return noDocuments('INVALID_URL');
  }
  if (!(await (deps.isFetchable ?? isFetchableUrl)(url))) {
    return noDocuments('BLOCKED');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      redirect: 'error', // block redirects — a redirect could bypass the host allowlist
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return noDocuments('FETCH_FAILED');
  }
  if (!response.ok) {
    return noDocuments('HTTP_ERROR', response.status);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!ALLOWED_CONTENT_TYPES.some(type => contentType.includes(type))) {
    return noDocuments('UNSUPPORTED_CONTENT');
  }
  const declaredLength = Number(response.headers.get('content-length') ?? '0');
  if (declaredLength > MAX_FETCH_BYTES) {
    return noDocuments('TOO_LARGE');
  }

  // content-length may be absent (chunked) or spoofed, so it is never trusted on
  // its own — stream the body and abort once the cap is exceeded. This bounds
  // memory and prevents an OOM DoS from an oversized (or lying) response.
  const buf = await readCappedBody(response, MAX_FETCH_BYTES);
  if (!buf) {
    // null is either an over-cap body or a read failure; both leave nothing to keep.
    return noDocuments('TOO_LARGE');
  }
  if (buf.length === 0) {
    return noDocuments('EMPTY');
  }

  if (contentType.includes('text/html')) {
    const pdf = await renderHtmlToPdf(buf.toString('utf8')).catch(() => null);
    return pdf
      ? { documents: [{ ...pdf, filename: 'external.pdf' }], status: 'FETCHED' }
      : noDocuments('EMPTY');
  }

  // application/pdf
  return {
    documents: [
      {
        filename: 'external.pdf',
        mimeType: 'application/pdf',
        content: buf,
        size: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
      },
    ],
    status: 'FETCHED',
  };
}

/** {@link fetchInternalLink} without the status: the documents only. */
export async function fetchInternalLinkDocuments(
  body: string,
  internalLink: string,
  deps: InternalLinkDeps = {},
): Promise<ExtractedDocument[]> {
  return (await fetchInternalLink(body, internalLink, deps)).documents;
}
