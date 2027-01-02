import type { DrawnPage, NoPicture } from '../../../files/page-pictures.js';
import { getLogger, serializeError } from '../../../observability/log.js';

/**
 * Reading a document's own file, page by page, as pictures.
 *
 * `Document.file` is only an address. An agent behind the MCP server usually cannot open an
 * address, so it could not see what OCR leaves out, such as the lines of an invoice. So it gets
 * pictures of single pages. No PDF is parsed in this process: the service of
 * `packages/page-pictures` draws the files that the server keeps itself, and Cloudinary its own.
 *
 * `file` and `image` can be set by hand (`updateDocument`), so they are never fetched as they are.
 * For a file at Cloudinary, the account and the name are taken out of the address, and the address
 * to fetch is built from them. Accounts other than this deployment's are read too, because older
 * files were uploaded to them; what they hold is public to whoever has the address.
 */

const { log } = getLogger(import.meta.url);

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
  | { kind: 'page'; image: string; totalPages?: number }
  | { kind: 'pastEnd'; totalPages: number }
  | { kind: 'failed'; reason: string };

/** Reads the pages of one file. */
export type PageReader = {
  read: (page: number) => Promise<PageRead>;
  /** Only finds out whether there is such a page, for a reader that does not say how many there are. */
  ask?: (page: number) => Promise<PageRead>;
};

const jpeg = (bytes: Uint8Array) =>
  `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;

/** What Cloudinary says of a page the file does not have. */
const PAST_END = /only has (\d+) pages?/i;

async function readPageAtCloudinary(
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
      return { kind: 'page', image: jpeg(new Uint8Array(await response.arrayBuffer())) };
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

/** Reads a file that Cloudinary keeps. `pageUrl` is the address of one page as a JPEG. */
export function pagesAtCloudinary(
  pageUrl: (page: number) => string,
  fetchImpl: typeof fetch = fetch,
): PageReader {
  return {
    read: page => readPageAtCloudinary(pageUrl(page), 'GET', fetchImpl),
    ask: page => readPageAtCloudinary(pageUrl(page), 'HEAD', fetchImpl),
  };
}

/** In the words that an agent gets to read. */
const WHY_NO_PICTURE: Record<Exclude<NoPicture, 'NO_SUCH_PAGE'>, string> = {
  DAMAGED: 'the file is damaged',
  LOCKED: 'the file is locked with a password',
  NOT_SET_UP:
    'this server draws no pictures of pages, so open the file itself with documentFileLink',
  TOO_LARGE: 'it is too large to be drawn',
  TOO_SLOW: 'drawing it takes too long',
  UNKNOWN_KIND: 'the file is not a PDF or a picture',
};

/** Reads a file that the server keeps itself. Each page is drawn for this, and not kept. */
export function pagesDrawn({
  id,
  draw,
}: {
  id: string;
  draw: (page: number) => Promise<DrawnPage | null>;
}): PageReader {
  return {
    read: async page => {
      let drawn: DrawnPage | null;
      try {
        drawn = await draw(page);
      } catch (error) {
        log('error', 'page-not-drawn', { fileId: id, page, error: serializeError(error) });
        return {
          kind: 'failed',
          reason: 'the file storage or the service that draws pages did not answer',
        };
      }
      if (!drawn) {
        return { kind: 'failed', reason: 'the file is missing from the file storage' };
      }
      const { picture, pages, reason } = drawn;
      if (picture) {
        return { kind: 'page', image: jpeg(picture), ...(pages ? { totalPages: pages } : {}) };
      }
      return reason === 'NO_SUCH_PAGE'
        ? { kind: 'pastEnd', totalPages: pages ?? page - 1 }
        : { kind: 'failed', reason: WHY_NO_PICTURE[reason] };
    },
  };
}

/** Read `count` pages from `fromPage` on, and find out whether there are more. */
export async function readDocumentFilePages({
  fromPage,
  count,
  reader,
}: {
  fromPage: number;
  count: number;
  reader: PageReader;
}): Promise<DocumentFilePages> {
  if (!Number.isInteger(fromPage) || fromPage < 1) {
    throw new DocumentFileError('fromPage starts at 1.');
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_FILE_PAGES) {
    throw new DocumentFileError(`count must be between 1 and ${MAX_FILE_PAGES} pages.`);
  }

  const [reads, after] = await Promise.all([
    Promise.all(Array.from({ length: count }, (_, index) => reader.read(fromPage + index))),
    // So that `nextPage` never leads past the end.
    reader.ask?.(fromPage + count),
  ]);

  const totalPages =
    [...reads, after].map(read => read && 'totalPages' in read && read.totalPages).find(Boolean) ||
    null;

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
  const nextPage = fromPage + count;
  return { pages, nextPage: totalPages && nextPage > totalPages ? null : nextPage, totalPages };
}
