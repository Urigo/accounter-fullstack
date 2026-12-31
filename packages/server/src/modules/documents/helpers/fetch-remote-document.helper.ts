import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/**
 * Fetch a document from a caller-supplied URL, safely.
 *
 * A server that fetches arbitrary URLs on request is an SSRF primitive: it sits
 * inside the private network and will happily read the cloud metadata endpoint,
 * an internal admin panel, or `localhost` on behalf of whoever asked. Every
 * guard below exists for that reason, and each one is re-applied **after every
 * redirect** — checking only the submitted URL is the classic way this goes
 * wrong, since the attacker controls the redirect target too.
 *
 * Google Drive share links are *not* handled here; they are not download links
 * (`/file/d/<id>/view` answers with an HTML page) and need the Drive API. The
 * resolver routes those to `GoogleDriveProvider` before reaching this helper.
 */

/** Max bytes accepted from a remote document. */
export const MAX_REMOTE_DOCUMENT_BYTES = 25 * 1024 * 1024;
/** Max redirects followed before giving up. */
export const MAX_REDIRECTS = 5;
/** Wall-clock budget for one document fetch, including redirects. */
export const FETCH_TIMEOUT_MS = 30_000;

/**
 * Accepted content types, matched against the *response's* `Content-Type` — not
 * the URL's extension and not anything the caller claims. A `.pdf` URL that
 * answers with `text/html` is a login page or an error, and storing it would
 * file a web page as a financial record.
 */
const ALLOWED_REMOTE_MIME_TYPE_LIST = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/tiff',
] as const;

/** One of {@link ALLOWED_REMOTE_MIME_TYPES}; the only types {@link sniffDocumentType} may return. */
export type AllowedRemoteMimeType = (typeof ALLOWED_REMOTE_MIME_TYPE_LIST)[number];

/** The allowlist as a set, for looking up an arbitrary header value. */
export const ALLOWED_REMOTE_MIME_TYPES = new Set<string>(ALLOWED_REMOTE_MIME_TYPE_LIST);

/**
 * Content types that say nothing about the file. Some hosts serve real
 * documents this way — Stripe's hosted invoice and receipt PDF links answer with
 * `application/octet-stream` — so for these the type is taken from the file's
 * leading bytes instead (see {@link sniffDocumentType}), and a body the sniffer
 * cannot place is refused. A *declared* type outside the allowlist, `text/html`
 * above all, is still refused without looking at the body.
 */
export const GENERIC_REMOTE_MIME_TYPES = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
  'application/binary',
  'application/download',
  'application/x-download',
  'application/force-download',
]);

/**
 * The request's `Accept` header. It lists the allowlist first and then
 * `application/octet-stream` at low priority. Generic types are accepted, so
 * the header has to say so: otherwise a server that negotiates strictly may
 * answer an endpoint that serves only octet-stream with 406.
 */
const ACCEPT_HEADER = [...ALLOWED_REMOTE_MIME_TYPE_LIST, 'application/octet-stream;q=0.1'].join(
  ', ',
);

/**
 * Identify a document from its magic bytes, returning one of
 * {@link ALLOWED_REMOTE_MIME_TYPES} or `null`.
 *
 * Deliberately narrow: only signatures that open the file at offset 0 (or, for
 * the ISO-BMFF HEIC container, its fixed `ftyp` box) count, so an HTML page that
 * happens to mention `%PDF` somewhere is not a PDF.
 */
export function sniffDocumentType(bytes: Uint8Array): AllowedRemoteMimeType | null {
  const startsWith = (signature: number[], offset = 0) =>
    bytes.length >= offset + signature.length &&
    signature.every((byte, index) => bytes[offset + index] === byte);
  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));

  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (startsWith([0x49, 0x49, 0x2a, 0x00]) || startsWith([0x4d, 0x4d, 0x00, 0x2a])) {
    return 'image/tiff';
  }
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4);
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
    if (['mif1', 'msf1', 'heif'].includes(brand)) return 'image/heif';
  }
  return null;
}

/** Thrown for every refusal here, so the resolver can report it per URL. */
export class RemoteDocumentError extends Error {}

/**
 * Ranges that must never be reachable through this helper: loopback, private,
 * link-local (which includes the cloud metadata address 169.254.169.254),
 * carrier-grade NAT, multicast and reserved, and the IPv6 equivalents.
 *
 * A `BlockList` compares addresses, not their spelling, and one address has
 * several. The URL parser, for one, writes an IPv4-mapped IPv6 literal in hex
 * (`[::ffff:127.0.0.1]` becomes `[::ffff:7f00:1]`); the IPv4 rules below match
 * a mapped address in either form.
 */
const BLOCKED_ADDRESSES = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3], // multicast and reserved: 224.0.0.0 and up
] as const) {
  BLOCKED_ADDRESSES.addSubnet(network, prefix, 'ipv4');
}
BLOCKED_ADDRESSES.addAddress('::', 'ipv6');
BLOCKED_ADDRESSES.addAddress('::1', 'ipv6');
BLOCKED_ADDRESSES.addSubnet('fc00::', 7, 'ipv6'); // unique-local
BLOCKED_ADDRESSES.addSubnet('fe80::', 10, 'ipv6'); // link-local

/** Whether a literal IP address falls in one of the blocked ranges above. */
export function isBlockedIp(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '');
  const version = isIP(bare);
  if (version === 0) {
    return false;
  }
  return BLOCKED_ADDRESSES.check(bare, version === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Reject a URL before it is fetched. Applied to the submitted URL and again to
 * every redirect target.
 *
 * Hostnames that are not literal IPs are checked here by name only.
 * {@link assertResolvesToPublicAddress} then resolves them before each request.
 * Neither check closes DNS rebinding, because `fetch` resolves the name again.
 * The content-type check in {@link fetchRemoteDocument} adds one more layer,
 * but a weak one for generic types, which are accepted on their bytes. An
 * internal file server that answers `application/octet-stream` with a real PDF
 * passes it.
 */
export function assertFetchableUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    // No echo of the value: the message is logged, and the client's result already names the URL
    throw new RemoteDocumentError('Not a valid URL');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new RemoteDocumentError(
      `Unsupported URL scheme "${url.protocol}" — only http and https are fetched`,
    );
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostname) && isBlockedIp(hostname)) {
    throw new RemoteDocumentError(`Refusing to fetch a private or loopback address: ${hostname}`);
  }
  const lowerHost = hostname.toLowerCase();
  if (
    lowerHost === 'localhost' ||
    lowerHost.endsWith('.localhost') ||
    lowerHost.endsWith('.local')
  ) {
    throw new RemoteDocumentError(`Refusing to fetch a local address: ${hostname}`);
  }

  return url;
}

/**
 * Refuse a hostname that resolves to an address {@link isBlockedIp} blocks.
 * Applied before every request, both to the submitted URL and to each redirect
 * target.
 *
 * {@link assertFetchableUrl} can judge a name only by its spelling, so a public
 * name that points at a private address gets past it. This check closes that
 * case. It does not close DNS rebinding, because `fetch` resolves the name
 * again and can get a different answer. It fails closed: a name that does not
 * resolve is refused, and so is one still resolving when `signal` aborts.
 */
export async function assertResolvesToPublicAddress(url: URL, signal: AbortSignal): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostname)) {
    // A literal address has already been judged by assertFetchableUrl.
    return;
  }
  // `lookup` takes no signal, so the deadline is raced instead: a stalled
  // resolver would otherwise hold the request past FETCH_TIMEOUT_MS. The lookup
  // itself runs on, but nothing waits for it.
  const timedOut = () => new RemoteDocumentError(`Timed out resolving host: ${hostname}`);
  if (signal.aborted) {
    throw timedOut();
  }
  const addresses = await new Promise<LookupAddress[]>((resolve, reject) => {
    const onAbort = () => reject(timedOut());
    signal.addEventListener('abort', onAbort, { once: true });
    void lookup(hostname, { all: true })
      .then(resolve, () => reject(new RemoteDocumentError(`Could not resolve host: ${hostname}`)))
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
  if (addresses.length === 0 || addresses.some(({ address }) => isBlockedIp(address))) {
    throw new RemoteDocumentError(
      `Refusing to fetch a host that resolves to a private or loopback address: ${hostname}`,
    );
  }
}

/** `image/jpg` is a common spelling of `image/jpeg`; neither corrects the other. */
function sameType(a: string, b: string): boolean {
  const canonical = (type: string) => (type === 'image/jpg' ? 'image/jpeg' : type);
  return canonical(a) === canonical(b);
}

function unsupportedContentType(contentType: string): RemoteDocumentError {
  return new RemoteDocumentError(
    `Unsupported content type "${contentType || 'unknown'}" — expected a PDF or an image. ` +
      `A share link that renders a web page will land here; use a direct download link.`,
  );
}

/**
 * Best-effort filename: the last path segment, else a generic one. When the
 * type was read from the bytes, the segment's own extension says nothing about
 * the file, so it is replaced: `/invoice.bin` holding a PDF becomes
 * `invoice.pdf`.
 */
function filenameFromUrl(url: URL, contentType: string, typeFromBytes: boolean): string {
  const extension =
    (contentType === 'application/pdf' ? 'pdf' : contentType.split('/')[1]) || 'bin';
  const rawSegment = url.pathname.split('/').findLast(Boolean) ?? '';
  let segment = rawSegment;
  try {
    // A stray `%` (as in `/10%.pdf`) survives URL parsing and makes this throw.
    segment = decodeURIComponent(rawSegment);
  } catch {
    // Keep the raw segment: the name is best-effort, the download already succeeded.
  }
  const segmentExtension = /\.[a-z0-9]{2,5}$/i;
  if (segment && segmentExtension.test(segment)) {
    return typeFromBytes ? segment.replace(segmentExtension, `.${extension}`) : segment;
  }
  return `document.${extension}`;
}

/**
 * Drop a response's body without reading it. An unread body keeps its
 * connection checked out until the response is garbage-collected, and many
 * URLs are fetched at once, so a refused response or a redirect hop gives its
 * connection back straight away.
 */
function discardBody(response: Response): void {
  // A locked body is already being read, and its reader cancels it.
  void response.body?.cancel().catch(() => {});
}

function overLimit(size?: number): RemoteDocumentError {
  const limit = `${MAX_REMOTE_DOCUMENT_BYTES / 1024 / 1024}MB limit`;
  return new RemoteDocumentError(
    size === undefined
      ? `Document is over the ${limit}`
      : `Document is ${Math.round(size / 1024 / 1024)}MB, over the ${limit}`,
  );
}

/**
 * Read the body as a stream and stop at {@link MAX_REMOTE_DOCUMENT_BYTES}. A
 * chunked response carries no `Content-Length`, so reading it whole first would
 * let it grow in memory until the fetch timed out.
 */
async function readCappedBody(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader();
  if (!reader) {
    return new Uint8Array(0);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > MAX_REMOTE_DOCUMENT_BYTES) {
        throw overLimit();
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof RemoteDocumentError) {
      throw error;
    }
    throw new RemoteDocumentError(
      `Failed reading document body: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Fetch one document. Redirects are followed manually so each hop can be
 * re-validated; `fetch`'s own `redirect: 'follow'` would hide the intermediate
 * targets and defeat {@link assertFetchableUrl} and
 * {@link assertResolvesToPublicAddress}.
 */
export async function fetchRemoteDocument(rawUrl: string): Promise<File> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  // The response whose body nobody has started reading. Every refusal leaves
  // through `finally`, which discards it.
  let unread: Response | undefined;
  try {
    let url = assertFetchableUrl(rawUrl);
    let response: Response | undefined;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertResolvesToPublicAddress(url, controller.signal);
      response = await fetch(url, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { Accept: ACCEPT_HEADER },
      }).catch(error => {
        throw new RemoteDocumentError(
          `Failed fetching document: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
      unread = response;

      if (response.status < 300 || response.status >= 400) {
        break;
      }
      // A redirect's body is never read, and the next hop shares the controller,
      // so the body is dropped here rather than by aborting.
      discardBody(response);
      unread = undefined;
      const location = response.headers.get('location');
      if (!location) {
        throw new RemoteDocumentError(
          `Redirect with no Location header (status ${response.status})`,
        );
      }
      // Re-validating here is the point of the manual loop.
      url = assertFetchableUrl(new URL(location, url).toString());
      response = undefined;
    }

    if (!response) {
      throw new RemoteDocumentError(`Too many redirects (over ${MAX_REDIRECTS})`);
    }
    if (!response.ok) {
      throw new RemoteDocumentError(`Document URL returned HTTP ${response.status}`);
    }

    const contentType = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const isGenericType = GENERIC_REMOTE_MIME_TYPES.has(contentType);
    if (!isGenericType && !ALLOWED_REMOTE_MIME_TYPES.has(contentType)) {
      throw unsupportedContentType(contentType);
    }

    // Trust the declared length only to fail early; the real check is on the
    // bytes actually received, since the header is attacker-controlled.
    const declared = Number(response.headers.get('content-length') ?? Number.NaN);
    if (Number.isFinite(declared) && declared > MAX_REMOTE_DOCUMENT_BYTES) {
      throw overLimit(declared);
    }

    // From here the reader owns the body, and cancels it if it stops early.
    unread = undefined;
    const bytes = await readCappedBody(response);
    if (bytes.byteLength === 0) {
      throw new RemoteDocumentError('Document URL returned an empty body');
    }

    // The bytes decide the type whenever they are recognised. A generic declared
    // type is never trusted as-is: whatever the sniffer cannot place as a PDF or
    // an image is refused. An allowlisted declared type the bytes contradict (a
    // JPEG served as `image/png`) is corrected, so Cloudinary and OCR are told
    // what the file is. Sniffing cannot refuse a declared allowlisted type: it
    // only ever returns allowlisted types, and the declared one stands when the
    // bytes are not recognised.
    const sniffed = sniffDocumentType(bytes.subarray(0, 16));
    if (isGenericType && !sniffed) {
      throw new RemoteDocumentError(
        `Unsupported content type "${contentType || 'unknown'}" — the file at this URL is not ` +
          `a PDF or a supported image.`,
      );
    }
    const documentType = sniffed && !sameType(sniffed, contentType) ? sniffed : contentType;
    const typeFromBytes = documentType !== contentType;

    return new File([bytes], filenameFromUrl(url, documentType, typeFromBytes), {
      type: documentType,
    });
  } finally {
    if (unread) {
      discardBody(unread);
    }
    // Nothing of this fetch is used past this point: aborting is the backstop
    // for any connection a body cancel left open.
    controller.abort();
    clearTimeout(timeout);
  }
}
