import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { listBusinesses, moveFiles } from '../files/move-files.js';
import { openFile } from '../files/open-file.js';
import type { CloudinaryUpload } from '../modules/app-providers/cloudinary.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import { setLogWriter } from '../observability/log.js';
import { TestDatabase } from './helpers/db-setup.js';
import { MadeUpRows } from './helpers/made-up-rows.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from './helpers/rls-role.js';
import { qualifyTable, testDbConfig } from './helpers/test-db-config.js';
import { createTriggerlessPool } from './helpers/triggerless-pool.js';

/** Files on their way from Cloudinary to a storage of our own. */

const OURS = randomUUID();
const THEIRS = randomUUID();
const TABLES = {
  files: 'owner_id',
  documents: 'owner_id',
  employee_expenses: 'owner_id',
  business_users: 'business_id',
  invitations: 'business_id',
};

const PICTURES = 'http://pictures.test:4010';
const PICTURE = Buffer.from('ffd8ffe0', 'hex');
const LOCK = `hashtext('accounter.move_files')`;

let testDb: TestDatabase;
let triggerless: Pool;
let rows: MadeUpRows;
let folder: string;
let lines: Record<string, unknown>[];

/** What the account at Cloudinary lists, what comes at which address, and what was asked for. */
let uploads: CloudinaryUpload[];
let answers: Map<string, () => Response | Promise<Response>>;
let asked: string[];
/** What happens once Cloudinary has listed its files. */
let meanwhile: (() => Promise<unknown>) | undefined;

const pool = () => testDb.getPool();
const linesOf = (msg: string) => lines.filter(line => line.msg === msg);
const notMoved = () => linesOf('file-not-moved').map(({ fileId }) => fileId);
const answerWith = (content: string, contentType = 'application/pdf') => () =>
  new Response(content, { headers: { 'content-type': contentType } });

const cloudinary = {
  cloudName: 'example',
  listUploads: async () => {
    const list = [...uploads];
    await meanwhile?.();
    return list;
  },
  originalAddressOf: ({ publicId }: CloudinaryUpload) =>
    `https://api.cloudinary.com/v1_1/example/image/download?public_id=${publicId}&signature=made-up`,
};
const fetchImpl: typeof fetch = async (input, init) => {
  const address = String(input);
  if (address.startsWith(PICTURES)) {
    const content = await new Response(init?.body).text();
    asked.push(`${address.slice(PICTURES.length)} of ${content}`);
  } else {
    asked.push(address);
  }
  init?.signal?.throwIfAborted();
  const answer = answers.get(address) ?? answers.get(new URL(address).origin);
  return answer ? answer() : new Response('no such file', { status: 404 });
};

type Wanted = {
  ownerId?: string;
  /** Of another account than ours there is no list. */
  account?: string;
  name?: string;
  kind?: CloudinaryUpload['resourceType'];
  format?: string;
  content?: string;
  contentType?: string;
  /** What the document names, when that is not the address of the file itself. */
  recorded?: string;
};

/** A file at Cloudinary that is on our list. */
async function put({
  ownerId = OURS,
  account = cloudinary.cloudName,
  name = randomUUID(),
  kind = 'image',
  format = 'pdf',
  content = `%PDF-1.7 ${name}`,
  contentType,
  recorded,
}: Wanted = {}) {
  const address = `https://res.cloudinary.com/${account}/${kind}/upload/v17/${ownerId}/${name}.${format}`;
  const publicId = `${ownerId}/${name}${kind === 'raw' ? `.${format}` : ''}`;
  const upload = { resourceType: kind, publicId, format, bytes: content.length, address };
  if (account === cloudinary.cloudName) {
    uploads.push(upload);
  }
  answers.set(address, answerWith(content, contentType));
  const row = await rows.add('files', {
    owner_id: ownerId,
    storage: 'CLOUDINARY',
    storage_key: recorded ?? address,
  });
  return { id: String(row.id), key: `${ownerId}/${row.id}`, address, content, upload };
}

const atCloudinary = (file: string) => `https://res.cloudinary.com/example/image/upload/${file}`;

const settings = () => ({ fileStorage: { folder }, pagePicturesUrl: PICTURES });
const move = (options: {
  businesses?: 'all' | string[];
  env?: Parameters<typeof moveFiles>[0];
  db?: DBProvider;
  signal?: AbortSignal;
  failedBefore?: Set<string>;
} = {}) =>
  moveFiles(
    options.env ?? settings(),
    options.db ?? new DBProvider(pool()),
    cloudinary,
    options.businesses ?? [OURS],
    { fetchImpl, signal: options.signal, failedBefore: options.failedBefore },
  );

const putMany = async (count: number, wanted?: Wanted) => {
  const files = [];
  for (let i = 0; i < count; i++) {
    files.push(await put(wanted));
  }
  return files;
};

async function onTheList(id: string) {
  const { rows: found } = await pool().query(
    `SELECT storage, storage_key, moved_from, content_type, size_bytes, sha256
    FROM ${qualifyTable('files')} WHERE id = $1`,
    [id],
  );
  return found[0];
}
const expectStillThere = async ({ id, address }: { id: string; address: string }) =>
  expect(await onTheList(id)).toEqual({
    storage: 'CLOUDINARY',
    storage_key: address,
    moved_from: null,
    content_type: null,
    size_bytes: null,
    sha256: null,
  });
const inOurStorage = (key: string) => readFile(join(folder, key), 'utf8');
const storedFiles = async () =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(({ parentPath, name }) => join(parentPath, name).slice(folder.length + 1))
    .toSorted();
async function alreadyStored(key: string, content: string) {
  await mkdir(dirname(join(folder, key)), { recursive: true });
  await writeFile(join(folder, key), content);
}

async function forget(tables: Record<string, string>) {
  for (const [table, column] of Object.entries(tables)) {
    await triggerless.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = ANY ($1)`, [
      [OURS, THEIRS],
    ]);
  }
}

beforeAll(async () => {
  testDb = new TestDatabase();
  await testDb.connect();
  await testDb.ensureLatestSchema();
  triggerless = createTriggerlessPool();
  rows = await MadeUpRows.connect(triggerless);
  await rows.add('business_users', { business_id: OURS, user_id: randomUUID() });
  await rows.add('invitations', { business_id: THEIRS });
}, 60_000);

afterAll(async () => {
  await forget(TABLES);
  await triggerless.end();
  await testDb.close();
}, 60_000);

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'accounter-moved-files-'));
  onTestFinished(() => rm(folder, { recursive: true }));
  uploads = [];
  asked = [];
  meanwhile = undefined;
  answers = new Map([
    [PICTURES, () => new Response(PICTURE, { headers: { 'x-page-count': '1' } })],
  ]);
  lines = [];
  setLogWriter(line => void lines.push(JSON.parse(line)));
});

afterEach(async () => {
  setLogWriter();
  const { files, documents, employee_expenses } = TABLES;
  await forget({ files, documents, employee_expenses });
});

describe('moving the files that are at Cloudinary', () => {
  it('brings them into our storage, where they open as before', async () => {
    const invoice = await put();
    const table = await put({ kind: 'raw', format: 'xlsx', content: 'a table' });
    const other = await put({ ownerId: THEIRS });
    answers.set(
      `${PICTURES}/pages/1`,
      () => (asked.at(-1)!.endsWith('a table') ? Response.json({ error: 'UNKNOWN_KIND' }, { status: 415 }) : new Response(PICTURE)),
    );

    expect(await move()).toEqual({
      businesses: 1,
      moved: 2,
      withoutPicture: 1,
      missing: 0,
      failed: 0,
      finished: true,
      left: 0,
      notCompared: 0,
      different: 0,
      atCloudinary: 3,
      notListed: 0,
      withoutFile: 0,
    });
    for (const [{ id, key, address, content }, type] of [
      [invoice, 'application/pdf'],
      [table, 'application/pdf'],
    ] as const) {
      expect(await onTheList(id)).toEqual({
        storage: 'OWN',
        storage_key: key,
        moved_from: address,
        content_type: type,
        size_bytes: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
      });
    }
    await expectStillThere(other);
    expect(asked).not.toContain(other.address);
    const picture = `pictures/1/${invoice.key}/1`;
    expect(await storedFiles()).toEqual([invoice.key, table.key, picture].toSorted());

    // Whoever looks at the document next needs neither Cloudinary nor another drawing.
    const unreachable: typeof fetch = () => Promise.reject(new Error('nobody was to be asked'));
    const open = async (page: number | null) => {
      const file = { ownerId: OURS, storage: 'OWN', storageKey: invoice.key, contentType: 'application/pdf' } as const;
      const opened = await openFile(settings(), file, page, { fetchImpl: unreachable });
      return Buffer.from(await new Response(opened!.body).arrayBuffer());
    };
    expect(String(await open(null))).toBe(invoice.content);
    expect(await open(1)).toEqual(PICTURE);
    expect(linesOf('files-moving')).toEqual([
      expect.objectContaining({ level: 'info', moved: 0, atCloudinary: 3 }),
      expect.objectContaining({ level: 'info', businessId: OURS, moved: 2, failed: 0 }),
    ]);
  });

  it('takes every business that somebody belongs to or is invited to, when nobody names one', async () => {
    const files = [await put(), await put({ ownerId: THEIRS })];
    // Other tests have businesses in this database too, and their files are not to move.
    const db = new DBProvider(pool());
    const all = await listBusinesses(db);
    expect(all).toEqual(expect.arrayContaining([OURS, THEIRS]));
    db.query = async () => ({ rows: [{ id: OURS }, { id: THEIRS }] }) as never;
    const done = { businesses: 'all', moved: 2, left: 0 };
    expect(await move({ businesses: 'all', db })).toMatchObject(done);
    for (const { id } of files) {
      expect(await onTheList(id)).toMatchObject({ storage: 'OWN' });
    }
  });

  it('takes a business too that everybody has left, by its folder', async () => {
    const invoice = await put();
    uploads.push({ ...invoice.upload, publicId: 'holidays/beach', address: atCloudinary('beach.jpg') });
    const db = new DBProvider(pool());
    db.query = async () => ({ rows: [{ id: THEIRS }] }) as never;
    expect(await listBusinesses(db, uploads)).toEqual([THEIRS, OURS]);
    const capitals = { ...invoice.upload, publicId: invoice.upload.publicId.toUpperCase() };
    expect(await listBusinesses(db, [capitals])).toEqual([THEIRS, OURS]);

    expect(await move({ businesses: 'all', db })).toMatchObject({ moved: 1, left: 0 });
    expect(await onTheList(invoice.id)).toMatchObject({ storage: 'OWN' });
  });

  it('takes the original when Cloudinary delivers a smaller picture', async () => {
    const photo = await put({ format: 'jpg', content: 'the photo with all that the camera noted' });
    answers.set(photo.address, answerWith('a smaller one', 'image/jpeg'));
    const original = cloudinary.originalAddressOf(photo.upload);
    answers.set(original, answerWith(photo.content, 'application/octet-stream'));
    expect(await move()).toMatchObject({ moved: 1, failed: 0 });
    expect(asked.slice(0, 2)).toEqual([photo.address, original]);
    expect(await inOurStorage(photo.key)).toBe(photo.content);
    expect(await onTheList(photo.id)).toMatchObject({ content_type: 'image/jpeg' });
  });

  it('takes the file itself when the document only knew a picture of it', async () => {
    const name = randomUUID();
    const recorded = `https://res.cloudinary.com/example/image/upload/v17/${OURS}/${name}.jpg`;
    const invoice = await put({ name, recorded });
    answers.set(recorded, answerWith('only its first page', 'image/jpeg'));
    expect(await move()).toMatchObject({ moved: 1, notListed: 0 });
    expect(await inOurStorage(invoice.key)).toBe(invoice.content);
    expect(await onTheList(invoice.id)).toMatchObject({ moved_from: recorded });
  });

  it('takes a file of another account as it comes, without a list to compare it with', async () => {
    const invoice = await put({ account: 'another' });
    expect(await move()).toMatchObject({ moved: 1, missing: 0, notCompared: 1, atCloudinary: 0 });
    expect(await inOurStorage(invoice.key)).toBe(invoice.content);
  });

  it('goes on where an earlier attempt has ended', async () => {
    const invoice = await put();
    await alreadyStored(invoice.key, invoice.content);
    expect(await move()).toMatchObject({ moved: 1, failed: 0 });
    expect(await onTheList(invoice.id)).toMatchObject({ storage: 'OWN' });
  });

  it('moves a file also when nobody can draw it just now', async () => {
    const invoice = await put();
    answers.set(PICTURES, () => Promise.reject(new Error('connection refused')));
    expect(await move()).toMatchObject({ moved: 1, withoutPicture: 1, failed: 0 });
    expect(linesOf('picture-not-drawn')).toEqual([
      expect.objectContaining({ level: 'warn', storageKey: invoice.key }),
    ]);
  });

  it('does not wait for the drawing of every file when nothing can be drawn', async () => {
    for (let i = 0; i < 10; i++) {
      await put();
      // A photo can be shown without its picture. That does not say that there is one.
      await put({ format: 'jpg', content: 'a photo', contentType: 'image/jpeg' });
    }
    let attempts = 0;
    answers.set(PICTURES, () => {
      attempts++;
      return Promise.reject(new Error('connection refused'));
    });
    expect(await move()).toMatchObject({ moved: 20, withoutPicture: 20, failed: 0 });
    expect(attempts).toBeGreaterThanOrEqual(10);
    expect(attempts).toBeLessThanOrEqual(13);
  });
});

describe('a file stays at Cloudinary', () => {
  it('when its account does not have it, and the others move', async () => {
    const lost = await put({ account: 'another' });
    answers.delete(lost.address);
    const invoice = await put();
    expect(await move()).toMatchObject({ moved: 1, missing: 1, failed: 0, left: 1, finished: true });
    await expectStillThere(lost);
    expect(linesOf('file-not-moved')).toEqual([
      expect.objectContaining({
        level: 'warn',
        fileId: lost.id,
        businessId: OURS,
        error: 'not at Cloudinary',
      }),
    ]);
    expect(await onTheList(invoice.id)).toMatchObject({ storage: 'OWN' });
  });

  it('when our account does not list it, as what comes may only be a picture of it', async () => {
    const photo = await put({ format: 'jpg' });
    uploads = [];
    const result = await move();
    expect(result).toMatchObject({ moved: 0, missing: 1, failed: 0, left: 1, finished: true });
    await expectStillThere(photo);
    expect(asked).toEqual([]);
    expect(notMoved()).toEqual([photo.id]);
  });

  it('when it came after the run began, until the next one, which has it on the list', async () => {
    const invoice = await put();
    let late: typeof invoice | undefined;
    meanwhile = async () => {
      late = await put();
    };
    const first = await move();
    expect(first).toMatchObject({ moved: 1, missing: 0, failed: 0, left: 1, finished: true });
    await expectStillThere(late!);
    meanwhile = undefined;
    expect(await move()).toMatchObject({ moved: 1, left: 0 });
    expect(await onTheList(late!.id)).toMatchObject({ storage: 'OWN' });
  });

  it.each([
    ['nor the original', 200],
    ['and the original is refused', 401],
  ])('when what comes is not as large as the list says, %s', async (_, status) => {
    const invoice = await put();
    answers.set(invoice.address, answerWith('half of'));
    answers.set(
      cloudinary.originalAddressOf(invoice.upload),
      () => new Response(status === 200 ? 'the half' : invoice.content, { status }),
    );
    expect(await move()).toMatchObject({ moved: 0, failed: 1, left: 1, finished: true });
    await expectStillThere(invoice);
    expect(await storedFiles()).toEqual([]);
    expect(JSON.stringify(linesOf('file-not-moved'))).toMatch(
      new RegExp(`keeps ${invoice.content.length} bytes, delivered 7, and answered ${status}`),
    );
  });

  it('when what comes is empty', async () => {
    const invoice = await put({ content: '' });
    expect(await move()).toMatchObject({ moved: 0, failed: 1 });
    await expectStillThere(invoice);
  });

  it('when our storage has something else under its name', async () => {
    const invoice = await put();
    await alreadyStored(invoice.key, invoice.content.replace('7', '6'));
    expect(await move()).toMatchObject({ moved: 0, failed: 1 });
    await expectStillThere(invoice);
    expect(notMoved()).toEqual([invoice.id]);
  });
});

describe('a run', () => {
  const refused = () => new Response(null, { status: 403 });

  it('takes what did not work before last, so that no other file waits behind it', async () => {
    const broken = await putMany(16);
    broken.forEach(({ address }) => answers.set(address, refused));
    await putMany(5);
    const failedBefore = new Set<string>();
    expect(await move({ failedBefore })).toMatchObject({ moved: 0, finished: false, left: 21 });
    expect(failedBefore.size).toBeGreaterThanOrEqual(10);
    expect(await move({ failedBefore })).toMatchObject({ moved: 5, left: 16 });

    broken.forEach(({ address, content }) => answers.set(address, answerWith(content)));
    expect(await move({ failedBefore })).toMatchObject({ moved: 16, left: 0, finished: true });
    expect([...failedBefore]).toEqual([]);
  });

  it('gives each that did not work its turn, also among many that never will', async () => {
    const files = await putMany(15);
    files.forEach(({ address }) => answers.set(address, refused));
    const failedBefore = new Set<string>();
    await move({ failedBefore });
    await move({ failedBefore });
    expect(failedBefore.size).toBe(15);

    const { id, address, content } = files.at(-1)!;
    answers.set(address, answerWith(content));
    expect(await move({ failedBefore })).toMatchObject({ moved: 1, left: 14 });
    expect(await onTheList(id)).toMatchObject({ storage: 'OWN' });
  });

  it('says that it got to all of them, also when the last ten did not work', async () => {
    (await putMany(10)).forEach(({ address }) => answers.set(address, refused));
    expect(await move()).toMatchObject({ failed: 10, finished: true });
  });

  it('stops when nothing works at Cloudinary', async () => {
    for (const { address } of await putMany(20)) {
      answers.set(address, () => new Response(null, { status: 500 }));
    }
    const result = await move();
    expect(result).toMatchObject({ moved: 0, finished: false, left: 20 });
    // Those that were on their way when the tenth failed may still fail too.
    expect(result!.failed).toBeGreaterThanOrEqual(10);
    expect(result!.failed).toBeLessThanOrEqual(13);
  });

  it('stops as well when some are not on the list, which says nothing about the others', async () => {
    for (const [i, { address, upload }] of (await putMany(40)).entries()) {
      if (i % 8 === 0) {
        uploads.splice(uploads.indexOf(upload), 1);
      } else {
        answers.set(address, refused);
      }
    }
    const result = await move();
    expect(result).toMatchObject({ moved: 0, finished: false, left: 40 });
    expect(result!.failed).toBeLessThanOrEqual(13);
  });

  it('stops when nothing works in our storage', async () => {
    await putMany(20);
    const env = { ...settings(), fileStorage: { folder: join(folder, 'not-there') } };
    const result = await move({ env });
    expect(result).toMatchObject({ moved: 0, finished: false });
    expect(result!.failed).toBeLessThanOrEqual(13);
  });

  it('goes on when files are missing, or when some fail between others', async () => {
    const files = await putMany(45);
    for (const [i, { address, upload }] of files.entries()) {
      if (i < 15) {
        answers.delete(address);
        uploads.splice(uploads.indexOf(upload), 1);
      } else if (i % 2 === 0) {
        answers.set(address, () => new Response(null, { status: 500 }));
      }
    }
    expect(await move()).toMatchObject({ missing: 15, failed: 15, moved: 15, finished: true });
  });

  it('does not try again in vain what Cloudinary has lost since', async () => {
    const { id, address, upload } = await put();
    const failedBefore = new Set([id]);
    answers.delete(address);
    uploads.splice(uploads.indexOf(upload), 1);
    expect(await move({ failedBefore })).toMatchObject({ missing: 1, failed: 0 });
    expect([...failedBefore]).toEqual([]);
  });

  it('ends at once when the server stops, and says nothing of the files on their way', async () => {
    const files = await putMany(20);
    const server = new AbortController();
    answers.set(files[6]!.address, () => {
      server.abort();
      return Promise.reject(new DOMException('ended', 'AbortError'));
    });
    const result = await move({ signal: server.signal });
    expect(result).toMatchObject({ failed: 0, finished: false });
    // Whatever was on its way may have been asked for.
    const begun = files.filter(({ address }) => asked.includes(address));
    expect(begun.length).toBeLessThanOrEqual(10);
    expect(linesOf('file-not-moved')).toEqual([]);
    expect(linesOf('picture-not-drawn')).toEqual([]);
    expect(result!.moved).toBeLessThanOrEqual(6);
    expect(result!.left).toBe(20 - result!.moved);

    answers.set(files[6]!.address, answerWith(files[6]!.content));
    expect(await move()).toMatchObject({ moved: result!.left, left: 0, finished: true });
  });

  it.each(['read', 'drawn'])('ends just as quietly while the last file is %s', async stage => {
    const invoice = await put();
    const server = new AbortController();
    answers.set(stage === 'read' ? invoice.address : PICTURES, () => {
      server.abort();
      return Promise.reject(new DOMException('ended', 'AbortError'));
    });
    const result = await move({ signal: server.signal });
    expect(result).toMatchObject({ moved: 0, failed: 0, left: 1, finished: false });
    expect(lines.map(({ msg }) => msg)).toEqual(['files-moving', 'files-moving']);
    await expectStillThere(invoice);
  });

  it('gets to every file of a business that has many', async () => {
    // None of them is on Cloudinary's list, so that there is nothing to wait for.
    await triggerless.query(
      `INSERT INTO ${qualifyTable('files')} (owner_id, storage, storage_key)
      SELECT $1, 'CLOUDINARY', $2 || n FROM generate_series(1, 501) n`,
      [OURS, atCloudinary('v17/many-')],
    );
    expect(await move()).toMatchObject({ missing: 501, left: 501, finished: true });
    expect(linesOf('files-moving').map(({ missing }) => missing)).toEqual([undefined, 500, 501]);
  });

  it('is the only one, whichever server it is on', async () => {
    const invoice = await put();
    const other = await pool().connect();
    try {
      await other.query(`SELECT pg_advisory_lock(${LOCK})`);
      expect(await move()).toBeNull();
      expect(asked).toEqual([]);
      await expectStillThere(invoice);

      await other.query(`SELECT pg_advisory_unlock(${LOCK})`);
      expect(await move()).toMatchObject({ moved: 1 });
      // It lets the next one in.
      const { rows: free } = await other.query(`SELECT pg_try_advisory_lock(${LOCK}) AS free`);
      expect(free).toEqual([{ free: true }]);
    } finally {
      await other.query(`SELECT pg_advisory_unlock_all()`);
      other.release();
    }
  });

  it('leaves a file as it is that somebody else has moved meanwhile', async () => {
    const invoice = await put();
    answers.set(invoice.address, async () => {
      await triggerless.query(
        `UPDATE ${qualifyTable('files')} SET storage = 'OWN', storage_key = 'theirs' WHERE id = $1`,
        [invoice.id],
      );
      return answerWith(invoice.content)();
    });
    expect(await move()).toMatchObject({ moved: 0, withoutPicture: 0, failed: 0, left: 0 });
    expect(await onTheList(invoice.id)).toMatchObject({ storage_key: 'theirs', moved_from: null });
  });

  it('needs a storage to move them into', async () => {
    await expect(move({ env: { ...settings(), fileStorage: null } })).rejects.toThrow(
      'There is no storage of our own to move files into',
    );
  });

  it('works when row-level security limits the login, as in production', async () => {
    const files = [await put(), await put({ ownerId: THEIRS })];
    await rows.add('documents', { owner_id: OURS, file_url: files[0]!.address });
    await ensureRlsRole(pool(), {
      grants: [
        { table: 'files', privileges: 'SELECT, UPDATE' },
        ...['documents', 'employee_expenses', 'business_users', 'invitations'].map(table => ({
          table,
          privileges: 'SELECT',
        })),
      ],
    });
    const limitedPool = new Pool({ ...testDbConfig, options: `-c role=${RLS_TEST_ROLE}` });
    try {
      const db = new DBProvider(limitedPool);
      expect(await listBusinesses(db)).toEqual(expect.arrayContaining([OURS, THEIRS]));
      expect(await move({ db, businesses: [OURS, THEIRS] })).toMatchObject({
        moved: 2,
        left: 0,
        notListed: 0,
        withoutFile: 1,
      });

      // Nobody has signed up yet, and the account at Cloudinary is used for something else too.
      db.query = async () => ({ rows: [] }) as never;
      uploads = [{ ...files[0]!.upload, publicId: 'older', address: atCloudinary('v1/older.pdf') }];
      const nothing = { moved: 0, left: 0, atCloudinary: 1, notListed: 1, withoutFile: 0 };
      expect(await move({ businesses: 'all', db })).toMatchObject(nothing);
    } finally {
      await limitedPool.end();
      await dropRlsRole(pool());
    }
  }, 30_000);
});

describe('before anything is deleted at Cloudinary, the run says', () => {
  it('how many files there are not on our list, and in which folders by their id', async () => {
    await put();
    const { upload } = await put({ ownerId: THEIRS });
    for (const publicId of ['older', `${THEIRS}/never-saved`, 'holidays/beach', 'work/a/b', 'c/d']) {
      uploads.push({ ...upload, publicId, address: atCloudinary(`v1/${publicId}.pdf`) });
    }
    expect(await move()).toMatchObject({ atCloudinary: 7, notListed: 5 });
    const folders = () => linesOf('files-not-listed').map(({ folder, files }) => [folder, files]);
    const expected = [['none', 1], [THEIRS, 1], ['other', 3]];
    expect(folders()).toEqual(expected);
    // What has moved already is known by where it was.
    expect(await move()).toMatchObject({ moved: 0, atCloudinary: 7, notListed: 5 });
    expect(folders()).toEqual([...expected, ...expected]);
  });

  it('how many of all that have moved nobody can compare, or are not the same any more', async () => {
    await put();
    await put({ account: 'another' });
    const replaced = await put();
    const deleted = await put();
    await put({ ownerId: THEIRS, account: 'another' });
    expect(await move()).toMatchObject({ moved: 4, notCompared: 1, different: 0 });
    replaced.upload.bytes++;
    uploads.splice(uploads.indexOf(deleted.upload), 1);
    expect(await move()).toMatchObject({ moved: 0, left: 0, notCompared: 2, different: 1 });
  });

  it('how many documents and receipts would lose their file', async () => {
    const file = await put();
    const document = (values: object) => rows.add('documents', { owner_id: OURS, ...values });
    await document({ file_id: file.id, file_url: file.address, image_url: file.address });
    await document({ file_url: 'https://drive.example.com/a.pdf' });
    await document({});
    const a = await document({ file_url: atCloudinary('v1/a.pdf').replace('https', 'http') });
    const b = await document({
      file_url: 'https://drive.example.com/b.pdf',
      image_url: atCloudinary('v1/b.jpg'),
    });
    const receipt = (values: object) => rows.add('employee_expenses', { owner_id: OURS, ...values });
    const c = await receipt({ receipt_file_url: atCloudinary('v1/c.jpg') });
    await receipt({ receipt_file_url: file.address, receipt_file_id: file.id });
    await rows.add('documents', { owner_id: THEIRS, file_url: atCloudinary('v1/d.pdf') });
    expect(await move()).toMatchObject({ withoutFile: 3 });
    const named = linesOf('document-without-file');
    expect(named.map(({ documentId, expenseId }) => documentId ?? expenseId).toSorted()).toEqual(
      [a.id, b.id, c.id].toSorted(),
    );
    expect(named.at(-1)).toMatchObject({ level: 'warn', businessId: OURS, expenseId: c.id });
    expect(await move({ businesses: [OURS, THEIRS] })).toMatchObject({ withoutFile: 4 });
  });
});
