import { createHash } from 'node:crypto';
import type { CloudinaryProvider, CloudinaryUpload } from '../modules/app-providers/cloudinary.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { holdConnection } from '../modules/app-providers/hold-connection.js';
import { getLogger, serializeError } from '../observability/log.js';
import { UUID_REGEX } from '../shared/constants.js';
import { createConcurrencyLimit } from '../shared/helpers/concurrency-limit.js';
import type { Environment } from '../shared/types/index.js';
import { openAtCloudinary } from './cloudinary-files.js';
import { download } from './download.js';
import { limitTo } from './find-file.js';
import { openPicture } from './open-file.js';
import { ownStorageOf } from './own-storage.js';
import { StorageError, type FileStorage } from './storage.js';
import { kindOf, ownKeyOf } from './store-file.js';

const { log } = getLogger(import.meta.url);

/** How many files are on their way at a time. Each is in memory as a whole. */
const AT_ONCE = 4;

/** How many files are looked up at a time, and after how many the log says how far it is. */
const PAGE_SIZE = 500;

/** When that many fail one after the other, it is not about the files. */
const FAILURES_IN_A_ROW = 10;

const FIRST_ID = '00000000-0000-0000-0000-000000000000';

export type FilesMove = {
  /** Whose files: of all businesses, or of how many. */
  businesses: 'all' | number;
  /** Now in our own storage. */
  moved: number;
  /** Of these, how many have no picture of their first page, such as a locked PDF. */
  withoutPicture: number;
  /** How many Cloudinary does not have, or does not list. Trying again does not help. */
  missing: number;
  /** How many could not be moved this time. */
  failed: number;
  /** Whether it got to all of them. Otherwise too many failed in a row, or the server stops. */
  finished: boolean;
  /** How many files of these businesses are still at Cloudinary. */
  left: number;
  /** Of all that have ever moved, how many are not on Cloudinary's list, which has their sizes. */
  notCompared: number;
  /** Of all that have ever moved, how many have another size than on that list. */
  different: number;
  /** How many files Cloudinary lists, of all businesses. */
  atCloudinary: number;
  /** Of these, how many are not on the list of files, so that nobody can open them in Accounter. */
  notListed: number;
  /** Documents and receipts of these businesses that know only an address at Cloudinary. */
  withoutFile: number;
};

type Options = {
  signal?: AbortSignal;
  /**
   * The files that did not work before, the one that was tried longest ago first. Hand the same set
   * to each run, which keeps it up to date. They come after the others, and in this order: otherwise
   * ten that never work would end every run at the same place.
   */
  failedBefore?: Set<string>;
  fetchImpl?: typeof fetch;
};
type Cloudinary = Pick<CloudinaryProvider, 'cloudName' | 'listUploads' | 'originalAddressOf'>;
type Original = { content: Uint8Array<ArrayBuffer>; contentType: string };

/**
 * Moves files from Cloudinary into our own storage. Each opens at its address all along, and
 * Cloudinary keeps what it has.
 *
 * A file counts as moved once it was read back from our storage, and is the one that Cloudinary
 * lists. So this can end at any moment, and goes on where it was when it runs again. Null when
 * another server is at it.
 */
export async function moveFiles(
  env: Pick<Environment, 'fileStorage' | 'pagePicturesUrl'>,
  db: DBProvider,
  cloudinary: Cloudinary,
  businesses: 'all' | readonly string[],
  options: Options = {},
): Promise<FilesMove | null> {
  const storage = ownStorageOf(env);
  if (!storage) {
    throw new Error('There is no storage of our own to move files into');
  }
  const { failedBefore = new Set<string>() } = options;
  const { client, isLost, release } = await holdConnection(db.pool);
  try {
    // The time as text: a `Date` is not as exact as the database.
    const { rows } = await client.query<{ alone: boolean; startedAt: string }>(
      `SELECT pg_try_advisory_lock(hashtext('accounter.move_files')) AS alone,
        now()::text AS "startedAt"`,
    );
    const { alone, startedAt } = rows[0]!;
    if (!alone) {
      return null;
    }

    const atCloudinary = await cloudinary.listUploads();
    log('info', 'files-moving', { moved: 0, atCloudinary: atCloudinary.length });
    const uploads = new Map(atCloudinary.map(upload => [uploadIn(upload.address), upload]));
    const everyBusiness = await listBusinesses(db, atCloudinary);
    const chosen = businesses === 'all' ? everyBusiness : businesses;
    const counts = { moved: 0, withoutPicture: 0, missing: 0, failed: 0 };
    let finished = true;
    let failuresInARow = 0;
    let notDrawnInARow = 0;
    const hasToStop = () =>
      options.signal?.aborted || isLost() || failuresInARow >= FAILURES_IN_A_ROW;

    const inTurn = createConcurrencyLimit(AT_ONCE);
    const move = async (ownerId: string, { id: fileId, storageKey: address }: ListedFile) => {
      if (hasToStop()) {
        finished = false;
        return;
      }
      try {
        const upload = uploads.get(uploadIn(address));
        const original = await readOriginal(cloudinary, address, upload, options);
        if (!original) {
          // Says nothing about whether the others work, so it does not count as a success.
          counts.missing++;
          failedBefore.delete(fileId);
          const details = { fileId, businessId: ownerId, error: 'not at Cloudinary' };
          log('warn', 'file-not-moved', details);
          return;
        }
        const kept = await keep(storage, ownKeyOf(ownerId, fileId), original, options);
        // Without the service that draws, no file waits for it.
        const picture =
          notDrawnInARow < FAILURES_IN_A_ROW
            ? await drawFirstPage(env, storage, { ownerId, ...kept }, options)
            : 'not now';
        notDrawnInARow = picture === 'not now' ? notDrawnInARow + 1 : 0;
        if (await recordMove(db, { fileId, ownerId, address, ...kept })) {
          counts.moved++;
          counts.withoutPicture += picture === 'kept' ? 0 : 1;
        }
        failuresInARow = 0;
        failedBefore.delete(fileId);
      } catch (error) {
        if (options.signal?.aborted) {
          finished = false;
          return;
        }
        counts.failed++;
        failuresInARow++;
        failedBefore.delete(fileId);
        failedBefore.add(fileId);
        const details = { fileId, businessId: ownerId, error: serializeError(error) };
        log('warn', 'file-not-moved', details);
      }
    };

    const waiting = new Map<string, () => Promise<void>>();
    for (const ownerId of chosen) {
      let files: ListedFile[] = [];
      do {
        const after = files.at(-1)?.id ?? FIRST_ID;
        files = await listFilesAtCloudinary(db, ownerId, { after, before: startedAt });
        const now: (() => Promise<void>)[] = [];
        for (const file of files) {
          if (failedBefore.has(file.id)) {
            waiting.set(file.id, () => move(ownerId, file));
          } else {
            now.push(() => move(ownerId, file));
          }
        }
        await Promise.all(now.map(inTurn));
        if (files.length > 0) {
          log('info', 'files-moving', { businessId: ownerId, ...counts });
        }
      } while (files.length === PAGE_SIZE && finished);
    }
    const last = [...failedBefore].flatMap(fileId => waiting.get(fileId) ?? []);
    await Promise.all(last.map(inTurn));
    return {
      businesses: businesses === 'all' ? 'all' : chosen.length,
      ...counts,
      finished,
      ...(await takeStock(db, chosen, everyBusiness, uploads)),
    };
  } finally {
    // The lock ends with the connection, but not at once: the next run would find it taken.
    await client.query(`SELECT pg_advisory_unlock_all()`).catch(() => {});
    release(true);
  }
}

/** The account and the kind, then maybe changes to a picture and a version, then the name. */
const UPLOADED = /^\/([^/]+)\/(image|raw|video)\/upload\/(?:(?:[^/]+\/)*?v\d+\/)?(.+)$/;

/**
 * The file that an address at Cloudinary is about. The same for the original, for a picture of its
 * first page, and with or without a version.
 */
export function uploadIn(address: string): string {
  const { pathname } = new URL(address);
  const [, account, kind, name] = UPLOADED.exec(pathname) ?? [];
  return name
    ? `${account}/${kind}/${kind === 'raw' ? name : name.replace(/\.[^./]+$/, '')}`
    : pathname;
}

/** The folder of a file, which is the id of its business. Empty for files from before the folders. */
function folderOf({ publicId }: CloudinaryUpload): string {
  return publicId.slice(0, Math.max(publicId.indexOf('/'), 0));
}

/** The same for the log: an id, `none` or `other`. People have named the others. */
function folderForLog(upload: CloudinaryUpload): string {
  const folder = folderOf(upload);
  if (folder === '') {
    return 'none';
  }
  return UUID_REGEX.test(folder) ? folder : 'other';
}

/**
 * Reads a file as Cloudinary keeps it. Null when it has none.
 *
 * What comes at an address may be a smaller picture of the file, and only the list can tell. So a
 * file of our own account has to be on it. Of another account there is no list, and the file is taken
 * as it comes.
 */
async function readOriginal(
  cloudinary: Cloudinary,
  recorded: string,
  upload: CloudinaryUpload | undefined,
  options: Options,
): Promise<Original | null> {
  if (!upload && new URL(recorded).pathname.startsWith(`/${cloudinary.cloudName}/`)) {
    return null;
  }
  const opened = await openAtCloudinary(upload?.address ?? recorded, null, options);
  const delivered = opened && {
    content: new Uint8Array(await new Response(opened.body).arrayBuffer()),
    contentType: opened.contentType,
  };
  if (!upload || delivered?.content.length === upload.bytes) {
    return delivered;
  }
  const response = await download(cloudinary.originalAddressOf(upload), options);
  const content = new Uint8Array(await response.arrayBuffer());
  if (!response.ok || content.length !== upload.bytes) {
    throw new StorageError(
      `Cloudinary keeps ${upload.bytes} bytes, delivered ${delivered?.content.length ?? 'none'}, and answered ${response.status} with ${content.length} when asked for the original`,
    );
  }
  return { content, contentType: delivered?.contentType ?? '' };
}

type Kept = { storageKey: string; contentType: string; content: Uint8Array };

/** Puts the file in our storage and reads it back. An earlier attempt may have put it there. */
async function keep(
  storage: FileStorage,
  storageKey: string,
  { content, contentType: declared }: Original,
  { signal }: Options,
): Promise<Kept> {
  if (content.length === 0) {
    throw new StorageError('Cloudinary answered with an empty file');
  }
  const contentType = kindOf(content, declared) ?? 'application/octet-stream';
  await storage.store(storageKey, content, contentType);
  const there = await storage.open(storageKey, { signal });
  if (!there || !Buffer.from(await new Response(there.body).arrayBuffer()).equals(content)) {
    throw new StorageError('What is in our storage under the name of the file is something else');
  }
  return { storageKey, contentType, content };
}

/**
 * Has the first page drawn and kept. A list of documents shows many of them at once, and drawing all
 * of them when somebody opens it would take long. What was not drawn now is drawn at the first look.
 */
async function drawFirstPage(
  env: Pick<Environment, 'pagePicturesUrl'>,
  storage: FileStorage,
  file: { ownerId: string; storageKey: string },
  options: Options,
): Promise<'kept' | 'none' | 'not now'> {
  try {
    const picture = await openPicture(env, storage, file, 1, options);
    await picture?.body.cancel();
    return picture ? 'kept' : 'none';
  } catch (error) {
    options.signal?.throwIfAborted();
    log('warn', 'picture-not-drawn', { storageKey: file.storageKey, error: serializeError(error) });
    return 'not now';
  }
}

/** From here on the file opens from our storage. False when somebody else has moved it meanwhile. */
function recordMove(
  db: DBProvider,
  file: { fileId: string; ownerId: string; address: string } & Kept,
): Promise<boolean> {
  return db.transaction(async client => {
    await limitTo(client, [file.ownerId]);
    const { rowCount } = await client.query(
      `UPDATE accounter_schema.files
      SET storage = 'OWN', storage_key = $3, moved_from = storage_key, content_type = $4,
        size_bytes = $5, sha256 = $6
      WHERE id = $1 AND storage = 'CLOUDINARY' AND storage_key = $2`,
      [
        file.fileId,
        file.address,
        file.storageKey,
        file.contentType,
        file.content.length,
        createHash('sha256').update(file.content).digest('hex'),
      ],
    );
    return rowCount === 1;
  });
}

/**
 * Somebody belongs to nearly every business, or is invited to it, and neither table hides any. One
 * that everybody has left still has its folder at Cloudinary.
 */
export async function listBusinesses(
  db: DBProvider,
  uploads: readonly CloudinaryUpload[] = [],
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT business_id AS id FROM accounter_schema.business_users
    UNION
    SELECT business_id FROM accounter_schema.invitations
    ORDER BY id`,
  );
  const folders = uploads.map(folderOf).filter(folder => UUID_REGEX.test(folder));
  return [...new Set([...rows.map(({ id }) => id), ...folders.map(id => id.toLowerCase())])];
}

type ListedFile = { id: string; storageKey: string };

/**
 * The next files of a business that are to move. One that has come since the run began is for the
 * next run, as it may not be on Cloudinary's list yet.
 */
function listFilesAtCloudinary(
  db: DBProvider,
  ownerId: string,
  { after, before }: { after: string; before: string },
): Promise<ListedFile[]> {
  return db.transaction(
    async client => {
      await limitTo(client, [ownerId]);
      const { rows } = await client.query<ListedFile>(
        `SELECT id, storage_key AS "storageKey"
        FROM accounter_schema.files
        WHERE owner_id = $1 AND storage = 'CLOUDINARY' AND id > $2
          AND created_at < $3::timestamptz
        ORDER BY id
        LIMIT $4`,
        [ownerId, after, before, PAGE_SIZE],
      );
      return rows;
    },
    { readOnly: true },
  );
}

type Stock = Pick<
  FilesMove,
  'left' | 'notCompared' | 'different' | 'atCloudinary' | 'notListed' | 'withoutFile'
>;

/** What somebody has to know before they delete anything at Cloudinary. */
async function takeStock(
  db: DBProvider,
  chosen: readonly string[],
  everyBusiness: readonly string[],
  uploads: ReadonlyMap<string, CloudinaryUpload>,
): Promise<Stock> {
  const { files, withoutFile } = await readList(db, chosen, everyBusiness);
  const counts = { left: 0, notCompared: 0, different: 0 };
  for (const { address, sizeBytes, hasMoved } of files.filter(({ isChosen }) => isChosen)) {
    const upload = uploads.get(uploadIn(address));
    if (!hasMoved) {
      counts.left++;
    } else if (!upload) {
      counts.notCompared++;
    } else if (upload.bytes !== sizeBytes) {
      counts.different++;
    }
  }

  const listed = new Set(files.map(({ address }) => uploadIn(address)));
  const notListed = [...uploads].filter(([name]) => !listed.has(name)).map(([, upload]) => upload);
  for (const [folder, inFolder] of Map.groupBy(notListed, folderForLog)) {
    log('info', 'files-not-listed', { folder, files: inFolder.length });
  }
  for (const named of withoutFile) {
    log('warn', 'document-without-file', named);
  }
  return {
    ...counts,
    atCloudinary: uploads.size,
    notListed: notListed.length,
    withoutFile: withoutFile.length,
  };
}

type FileOnList = {
  address: string;
  sizeBytes: number | null;
  hasMoved: boolean;
  /** Whether it belongs to one of the businesses whose files are to move. */
  isChosen: boolean;
};

/** The files that are or were at Cloudinary, and what names one that is not on the list. */
async function readList(
  db: DBProvider,
  chosen: readonly string[],
  everyBusiness: readonly string[],
): Promise<{ files: FileOnList[]; withoutFile: Record<string, unknown>[] }> {
  const all = [...new Set([...chosen, ...everyBusiness])];
  return db.transaction(
    async client => {
      await limitTo(client, all);
      const files = await client.query<FileOnList>(
        `SELECT COALESCE(moved_from, storage_key) AS address, size_bytes AS "sizeBytes",
          moved_from IS NOT NULL AS "hasMoved", owner_id = ANY ($2::uuid[]) AS "isChosen"
        FROM accounter_schema.files
        WHERE owner_id = ANY ($1::uuid[]) AND (storage = 'CLOUDINARY' OR moved_from IS NOT NULL)`,
        [all, chosen],
      );
      const atCloudinary = String.raw`^https?://res\.cloudinary\.com/`;
      const documents = await client.query(
        `SELECT owner_id AS "businessId", id AS "documentId"
        FROM accounter_schema.documents
        WHERE owner_id = ANY ($1::uuid[]) AND file_id IS NULL
          AND (file_url ~* $2 OR image_url ~* $2)`,
        [chosen, atCloudinary],
      );
      const receipts = await client.query(
        `SELECT owner_id AS "businessId", id AS "expenseId"
        FROM accounter_schema.employee_expenses
        WHERE owner_id = ANY ($1::uuid[]) AND receipt_file_id IS NULL AND receipt_file_url ~* $2`,
        [chosen, atCloudinary],
      );
      return { files: files.rows, withoutFile: [...documents.rows, ...receipts.rows] };
    },
    { readOnly: true },
  );
}
