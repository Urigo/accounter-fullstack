import { getLogger, serializeError } from '../observability/log.js';
import type { Environment } from '../shared/types/index.js';
import { openAtCloudinary } from './cloudinary-files.js';
import type { KeptFile } from './find-file.js';
import { ownStorageOf } from './own-storage.js';
import { drawPage } from './page-pictures.js';
import { StorageError, type FileStorage, type OpenedContent } from './storage.js';

const { log } = getLogger(import.meta.url);

/**
 * Raise it when pages are drawn in another way. Each is then drawn again, the next time that somebody
 * looks at it, and nobody is shown a former picture.
 */
export const PICTURES_VERSION = 1;

/** Photos that a browser shows by itself. They stand in for a picture that nobody draws. */
const SHOWN_PHOTOS: ReadonlySet<string | null> = new Set([
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

/**
 * Opens a file where it is kept, or a picture of one of its pages. Null when there is no such file
 * or page. `signal` ends the download too.
 */
export async function openFile(
  env: Pick<Environment, 'fileStorage' | 'pagePicturesUrl'>,
  file: Pick<KeptFile, 'ownerId' | 'storage' | 'storageKey' | 'contentType'>,
  page: number | null,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<OpenedContent | null> {
  const { storageKey, contentType } = file;
  if (file.storage === 'CLOUDINARY') {
    return openAtCloudinary(storageKey, page, options);
  }
  const own = ownStorageOf(env);
  if (!own) {
    throw new StorageError('The file is in a storage that this server is not set up for');
  }
  if (page !== null) {
    const isShownAnyway = page === 1 && SHOWN_PHOTOS.has(contentType);
    const picture = await openPicture(env, own, file, page, options).catch(error => {
      if (!isShownAnyway || options.signal?.aborted) {
        throw error;
      }
      log('warn', 'picture-not-drawn', { storageKey, page, error: serializeError(error) });
      return null;
    });
    if (picture || !isShownAnyway) {
      return picture;
    }
  }
  const opened = await own.open(storageKey, options);
  return opened && { ...opened, contentType: contentType ?? '' };
}

/** A picture of a page. It is drawn when somebody looks at the page for the first time, and kept. */
export async function openPicture(
  env: Pick<Environment, 'pagePicturesUrl'>,
  storage: FileStorage,
  { ownerId, storageKey }: Pick<KeptFile, 'ownerId' | 'storageKey'>,
  page: number,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<OpenedContent | null> {
  const contentType = 'image/jpeg';
  const key = `pictures/${PICTURES_VERSION}/${storageKey}/${page}`;
  const kept = await storage.open(key, options);
  if (kept) {
    return { ...kept, contentType };
  }
  const open = (signal: AbortSignal) => storage.open(storageKey, { signal });
  const drawn = await drawPage(env, { ownerId, key: storageKey, open }, page, options);
  if (!drawn?.picture) {
    return null;
  }
  try {
    // Somebody else may have looked at the page at the same time. Then theirs is kept.
    await storage.store(key, drawn.picture, contentType);
  } catch (error) {
    log('warn', 'picture-not-kept', { storageKey, page, error: serializeError(error) });
  }
  const { picture } = drawn;
  return { body: new Response(picture).body!, size: picture.byteLength, contentType };
}
