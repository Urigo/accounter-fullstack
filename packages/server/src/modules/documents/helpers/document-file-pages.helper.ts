/**
 * Reading a document's own file, page by page, as pictures.
 *
 * `Document.file` is only an address. An agent behind the MCP server usually cannot open an
 * address, so it could not see what OCR leaves out, such as the lines of an invoice. Every stored
 * file is kept by Cloudinary as an `image` resource, PDF included, and Cloudinary draws any single
 * page of it as a JPEG. That is what is read here, so no PDF is parsed in this process.
 *
 * Only Cloudinary is ever asked. `file` and `image` can be set by hand (`updateDocument`), so they
 * are never fetched as they are: the account and the name are taken out of the address, and the
 * address to fetch is built from them. Accounts other than this deployment's are read too, because
 * older files were uploaded to them; what they hold is public to whoever has the address.
 */

/** Most pages one read returns. */
export const MAX_FILE_PAGES = 5;
export const DEFAULT_FILE_PAGES = 3;

/**
 * Most base64 characters the pages of one read add up to. The answer travels through an assistant's
 * tool result, and some clients drop one of about a megabyte. The first page is always returned.
 */
export const MAX_FILE_PAGES_BASE64 = 900_000;

const FETCH_TIMEOUT_MS = 30_000;
const DELIVERY_HOST = 'res.cloudinary.com';

/** Thrown for what the caller should be told in these words. */
export class DocumentFileError extends Error {}

/** A file kept by Cloudinary. */
export type StoredFile = {
  cloudName: string;
  publicId: string;
  version?: string;
  /** Whether the server may sign requests for it. */
  sign: boolean;
};

/** `/<account>/image/upload/v<version>/<folders>/<name>.<format>` */
const STORED_IMAGE_PATH =
  /^\/([\w-]+)\/image\/upload\/(?:v(\d+)\/)?((?:[\w-]+\/)*[\w-]+)\.[a-z0-9]+$/i;

/**
 * The names our own uploads get have no underscore, and every Cloudinary transformation does
 * (`w_100`). Signing only names without one keeps a hand-written address from getting a
 * transformation of its choice signed.
 */
const SIGNABLE_NAME = /^[a-z0-9/-]+$/i;

/** The first of the addresses that is a picture or PDF kept by Cloudinary, or null. */
export function storedFileOf(
  urls: ReadonlyArray<string | null | undefined>,
  ownCloudName: string | undefined,
): StoredFile | null {
  for (const raw of urls) {
    if (!raw || !URL.canParse(raw)) {
      continue;
    }
    const url = new URL(raw);
    const match =
      url.hostname === DELIVERY_HOST && !url.port ? STORED_IMAGE_PATH.exec(url.pathname) : null;
    if (match) {
      const [, cloudName, version, publicId] = match;
      return {
        cloudName: cloudName!,
        publicId: publicId!,
        ...(version ? { version } : {}),
        sign: cloudName === ownCloudName && SIGNABLE_NAME.test(publicId!),
      };
    }
  }
  return null;
}

export type DocumentFilePages = {
  pages: Array<{ page: number; image: string }>;
  nextPage: number | null;
  totalPages: number | null;
};

type PageRead =
  | { kind: 'page'; image: string }
  | { kind: 'pastEnd'; totalPages: number }
  | { kind: 'failed'; reason: string };

/** What Cloudinary says of a page the file does not have. */
const PAST_END = /only has (\d+) pages?/i;

async function readPage(
  url: string,
  method: 'GET' | 'HEAD',
  fetchImpl: typeof fetch,
): Promise<PageRead> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.ok) {
      const type = response.headers.get('content-type')?.split(';')[0]?.trim();
      if (type !== 'image/jpeg') {
        await response.body?.cancel();
        return { kind: 'failed', reason: 'file storage did not answer with a picture' };
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      return { kind: 'page', image: `data:image/jpeg;base64,${bytes.toString('base64')}` };
    }
    await response.body?.cancel();
  } catch {
    return { kind: 'failed', reason: 'file storage did not answer' };
  }
  const pastEnd = PAST_END.exec(response.headers.get('x-cld-error') ?? '');
  return pastEnd
    ? { kind: 'pastEnd', totalPages: Number(pastEnd[1]) }
    : { kind: 'failed', reason: `file storage answered ${response.status}` };
}

/** Read `count` pages from `fromPage` on, and find out whether there are more. */
export async function readDocumentFilePages({
  fromPage,
  count,
  pageUrl,
  fetchImpl = fetch,
}: {
  fromPage: number;
  count: number;
  /** The address of one page as a JPEG. */
  pageUrl: (page: number) => string;
  fetchImpl?: typeof fetch;
}): Promise<DocumentFilePages> {
  if (!Number.isInteger(fromPage) || fromPage < 1) {
    throw new DocumentFileError('fromPage starts at 1.');
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_FILE_PAGES) {
    throw new DocumentFileError(`count must be between 1 and ${MAX_FILE_PAGES} pages.`);
  }

  const [reads, after] = await Promise.all([
    Promise.all(
      Array.from({ length: count }, (_, index) =>
        readPage(pageUrl(fromPage + index), 'GET', fetchImpl),
      ),
    ),
    // Only asked whether it exists, so that `nextPage` never leads past the end.
    readPage(pageUrl(fromPage + count), 'HEAD', fetchImpl),
  ]);

  const pastEnd = [...reads, after].find(read => read.kind === 'pastEnd');
  const totalPages = pastEnd?.totalPages ?? null;

  const pages: DocumentFilePages['pages'] = [];
  let size = 0;
  for (const [index, read] of reads.entries()) {
    const page = fromPage + index;
    if (read.kind === 'pastEnd') {
      return { pages, nextPage: null, totalPages };
    }
    if (read.kind === 'failed') {
      if (!pages.length) {
        throw new DocumentFileError(
          `Page ${page} of the document's file could not be read: ${read.reason}.`,
        );
      }
      return { pages, nextPage: page, totalPages };
    }
    size += read.image.length;
    if (pages.length && size > MAX_FILE_PAGES_BASE64) {
      return { pages, nextPage: page, totalPages };
    }
    pages.push({ page, image: read.image });
  }
  return { pages, nextPage: after.kind === 'pastEnd' ? null : fromPage + count, totalPages };
}
