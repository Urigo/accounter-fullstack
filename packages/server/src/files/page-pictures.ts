import { sniffDocumentType } from '../modules/documents/helpers/fetch-remote-document.helper.js';
import { getCacheInstance } from '../shared/helpers/cache.js';
import {
  createConcurrencyLimit,
  createConcurrencyLimitByKey,
} from '../shared/helpers/concurrency-limit.js';
import { sleep } from '../shared/helpers/promises.js';
import type { Environment } from '../shared/types/index.js';
import { StorageError, type OpenedFile } from './storage.js';

/** Each holds a whole file in memory. The others wait for their turn. */
const DRAWINGS_AT_ONCE = 4;

/** Anybody can send a business files that take long to draw. Others do not wait for all of them. */
const DRAWINGS_PER_BUSINESS = 2;

/** The service takes no larger file. */
const LARGEST_FILE = 50 * 2 ** 20;

/** No page comes near it. */
const LARGEST_PICTURE = 10 * 2 ** 20;

/** For reading the file and drawing the page. */
const TIME_LIMIT_MS = 60_000;

/** How often to ask the service while it has too much to do, and how long to wait in between. */
const ATTEMPTS = 3;
const PAUSE_MS = 5000;

/** Why there is no picture of a page. Asking again soon does not help. */
const REASONS = [
  'DAMAGED',
  'LOCKED',
  'NO_SUCH_PAGE',
  'TOO_LARGE',
  'TOO_SLOW',
  'UNKNOWN_KIND',
] as const;

export type NoPicture = (typeof REASONS)[number] | 'NOT_SET_UP';

/** A picture of a page, as a JPEG. `pages` is how many the file has, when that is known. */
export type DrawnPage = { pages: number | null } & (
  { picture: Uint8Array<ArrayBuffer>; reason?: undefined } | { picture: null; reason: NoPicture }
);

/** A file to draw a page of. */
export type DrawableFile = {
  ownerId: string;
  /** Tells it from every other file. */
  key: string;
  /** Null when it is not there. The signal ends the reading too. */
  open: (signal: AbortSignal) => Promise<OpenedFile | null>;
};

const inTurn = createConcurrencyLimit(DRAWINGS_AT_ONCE);
const inTurnOfBusiness = createConcurrencyLimitByKey(DRAWINGS_PER_BUSINESS);

/**
 * What has no picture, by its file and page: otherwise the whole file is read and sent again each
 * time that somebody looks. For an hour only, as the service may have lacked the memory for it.
 */
const refusals = getCacheInstance({ stdTTL: 60 * 60 });

/**
 * Has a page of a file drawn by the service of `packages/page-pictures`. It opens files where they
 * can do no harm, as anybody may have sent them. Null when the file is not there.
 */
export async function drawPage(
  { pagePicturesUrl }: Pick<Environment, 'pagePicturesUrl'>,
  file: DrawableFile,
  page: number,
  {
    dpi,
    signal,
    fetchImpl = fetch,
  }: {
    /** How large, from 50 to 200, which is the usual size. */
    dpi?: number;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<DrawnPage | null> {
  if (!pagePicturesUrl) {
    return { picture: null, reason: 'NOT_SET_UP', pages: null };
  }
  const wanted = `pages/${page}${dpi ? `?dpi=${dpi}` : ''}`;
  const refused = refusals.get<DrawnPage>(`${file.key}/${wanted}`);
  if (refused) {
    return refused;
  }

  const drawn = await inTurnOfBusiness(file.ownerId, () =>
    inTurn(async () => {
      // Whoever asked may have left while they waited for their turn.
      signal?.throwIfAborted();
      const timeLimit = AbortSignal.timeout(TIME_LIMIT_MS);
      const ended = signal ? AbortSignal.any([signal, timeLimit]) : timeLimit;
      const content = await readFile(file, ended);
      if (content === 'TOO_LARGE') {
        return { picture: null, reason: content, pages: null };
      }
      return content && askService(new URL(wanted, pagePicturesUrl), content, ended, fetchImpl);
    }),
  );
  if (drawn?.reason) {
    refusals.set(`${file.key}/${wanted}`, drawn);
  }
  return drawn;
}

async function readFile(
  { open }: DrawableFile,
  signal: AbortSignal,
): Promise<ArrayBuffer | 'TOO_LARGE' | null> {
  const opened = await open(signal);
  if (opened && opened.size !== null && opened.size > LARGEST_FILE) {
    await opened.body.cancel();
    return 'TOO_LARGE';
  }
  return opened && new Response(opened.body).arrayBuffer();
}

async function askService(
  address: URL,
  body: ArrayBuffer,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
): Promise<DrawnPage> {
  try {
    for (let attempt = 1; ; attempt++) {
      const response = await fetchImpl(address, {
        method: 'POST',
        body,
        redirect: 'error',
        signal,
      });
      if (response.status !== 503 || attempt === ATTEMPTS) {
        return await readAnswer(response);
      }
      await response.body?.cancel();
      await sleep(PAUSE_MS);
    }
  } catch (cause) {
    throw cause instanceof StorageError
      ? cause
      : new StorageError('The service that draws pages did not answer', { cause });
  }
}

async function readAnswer(response: Response): Promise<DrawnPage> {
  const count = response.headers.get('x-page-count');
  const pages = count === null ? null : Number(count);
  if (response.ok) {
    return { picture: await readPicture(response), pages };
  }
  const { error } = (await response.json().catch(() => ({}))) as { error?: unknown };
  const reason = REASONS.find(known => known === error);
  if (!reason) {
    throw new StorageError(`The service that draws pages answered ${response.status}`);
  }
  return { picture: null, reason, pages };
}

/**
 * The service opens files that anybody sent. A picture is kept, and shown to people from then on, so
 * not even its answer is taken for one without a look.
 */
async function readPicture({ body }: Response): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of body ?? []) {
    size += part.length;
    if (size > LARGEST_PICTURE) {
      throw new StorageError('The service that draws pages answered with too much');
    }
    parts.push(part);
  }
  const picture = Buffer.concat(parts);
  if (sniffDocumentType(picture.subarray(0, 16)) !== 'image/jpeg') {
    throw new StorageError('The service that draws pages did not answer with a picture');
  }
  return picture;
}
