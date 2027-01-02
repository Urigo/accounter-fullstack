import { download } from './download.js';
import { StorageError, type OpenedContent } from './storage.js';

const DELIVERY_ORIGIN = 'https://res.cloudinary.com';

/** The account and how the file is delivered, then the file, then its ending. */
const DRAWABLE = /^(\/[^/]+\/(?:image|video)\/upload\/)(.+)\.[^./]+$/i;

/** What Cloudinary answers for a file it does not have, and for a page past the last one. */
const NOTHING_THERE: ReadonlySet<number> = new Set([400, 404, 410]);

/**
 * The address to fetch. `key` is the address of the original. A page is the address that Cloudinary
 * itself draws pictures at, built from the parts of the key; null when it cannot draw one.
 */
function addressOf(key: string, page: number | null): string | null {
  if (!URL.canParse(key) || new URL(key).origin !== DELIVERY_ORIGIN) {
    return null;
  }
  if (page === null) {
    return new URL(key).href;
  }
  const [, delivery, file] = DRAWABLE.exec(new URL(key).pathname) ?? [];
  if (!delivery) {
    return null;
  }
  return `${DELIVERY_ORIGIN}${delivery}${page > 1 ? `pg_${page}/` : ''}${file}.jpg`;
}

/**
 * Opens a file that is kept at Cloudinary, or one of its pages as a JPEG. Null when there is no such
 * file or page. `signal` ends the download too.
 */
export async function openAtCloudinary(
  key: string,
  page: number | null,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<OpenedContent | null> {
  const address = addressOf(key, page);
  if (!address) {
    return null;
  }
  const response = await download(address, options);
  if (response.ok && response.body) {
    const size = Number(response.headers.get('content-length') ?? Number.NaN);
    return {
      body: response.body,
      contentType: response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '',
      // An encoded answer arrives decoded here, and then has another size.
      size: response.headers.has('content-encoding') || !Number.isInteger(size) ? null : size,
    };
  }
  await response.body?.cancel();
  if (NOTHING_THERE.has(response.status)) {
    return null;
  }
  throw new StorageError(`The file storage answered ${response.status}`);
}
