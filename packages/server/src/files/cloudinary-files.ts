/** A file, or a picture of a page, on its way out of the storage. */
export type OpenedFile = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  /** In bytes, when the storage says so. */
  size: number | null;
};

/** The storage did not answer, or not with the file. Trying again may help. */
export class StorageError extends Error {
  override name = 'StorageError';
}

const DELIVERY_ORIGIN = 'https://res.cloudinary.com';

/** How long the storage has to begin its answer. */
const ANSWER_TIMEOUT_MS = 30_000;

/** How long a download may take, so that a reader who stopped reading does not hold it for ever. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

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
  { signal, fetchImpl = fetch }: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<OpenedFile | null> {
  const address = addressOf(key, page);
  if (!address) {
    return null;
  }

  const download = new AbortController();
  const end = () => download.abort();
  const timer = setTimeout(end, ANSWER_TIMEOUT_MS);
  // Not `AbortSignal.any`: it takes no signal of a request that came in through Yoga, which has a
  // class of its own for them.
  signal?.addEventListener('abort', end, { once: true });
  if (signal?.aborted) {
    end();
  }
  let response: Response;
  try {
    response = await fetchImpl(address, { redirect: 'error', signal: download.signal });
  } catch (cause) {
    throw new StorageError('The file storage did not answer', { cause });
  } finally {
    clearTimeout(timer);
  }

  if (response.ok && response.body) {
    // By then it is over, or stuck.
    setTimeout(end, DOWNLOAD_TIMEOUT_MS).unref();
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
