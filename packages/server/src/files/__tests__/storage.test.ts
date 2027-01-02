import { mkdtemp, readdir, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { AzureStorage } from '../azure-storage.js';
import { FolderStorage } from '../folder-storage.js';
import { storeOnce, type FileStorage, type OpenedFile } from '../storage.js';

/** What the storage opened on the disk: each has to be closed again. */
const handles = vi.hoisted(() => [] as FileHandle[]);
vi.mock('node:fs/promises', async importOriginal => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  const open: typeof original.open = async (...args) => {
    const handle = await original.open(...args);
    handles.push(handle);
    return handle;
  };
  return { ...original, open };
});

const KEY = 'aa000000-0000-4000-8000-000000000001/0197f0a0-1111-7000-8000-000000000001';
const CONTENT = Buffer.from('%PDF-1.7 made up');
const IDENTITY = { url: 'http://localhost:41/token?', header: 'who-this-server-is' };

type Answer = (request: Request) => Response | Promise<Response>;

const refused = (status: number, code: string) =>
  new Response(null, { status, headers: { 'x-ms-error-code': code } });

/** A stand-in for Azure: the address that hands out tokens, and the storage. */
function azure({
  storage,
  token = () =>
    Response.json({ access_token: 'token-1', expires_on: String(Date.now() / 1000 + 86_400) }),
}: {
  storage?: Answer;
  token?: Answer;
} = {}) {
  const blobs = new Map<string, { content: Buffer; contentType: string | null }>();
  const requests: Request[] = [];
  const answer: Answer = async request => {
    const { pathname } = new URL(request.url);
    if (request.method === 'PUT') {
      const content = Buffer.from(await request.arrayBuffer());
      if (blobs.has(pathname)) {
        return refused(409, 'BlobAlreadyExists');
      }
      blobs.set(pathname, { content, contentType: request.headers.get('content-type') });
      return new Response(null, { status: 201 });
    }
    const blob = blobs.get(pathname);
    return blob
      ? new Response(new Uint8Array(blob.content), {
          headers: { 'content-length': String(blob.content.length) },
        })
      : refused(404, 'BlobNotFound');
  };
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url.startsWith('http://localhost:41/')) {
      return token(request);
    }
    requests.push(request.clone());
    return (storage ?? answer)(request);
  });
  return {
    blobs,
    requests,
    answer,
    fetchImpl,
    storage: new AzureStorage('https://files.example.com/documents', IDENTITY, fetchImpl),
  };
}

async function folder() {
  const path = await mkdtemp(join(tmpdir(), 'accounter-files-'));
  onTestFinished(() => rm(path, { recursive: true }));
  return { path, storage: new FolderStorage(path) };
}

async function contentOf(storage: FileStorage, key = KEY) {
  const file = await storage.open(key);
  return file && { size: file.size, content: Buffer.from(await new Response(file.body).bytes()) };
}

describe.each([
  ['a folder', async (): Promise<FileStorage> => (await folder()).storage],
  ['Azure', async (): Promise<FileStorage> => azure().storage],
])('files in %s', (_name, make) => {
  it('gives back exactly what it was given', async () => {
    const storage = await make();
    await storage.store(KEY, CONTENT, 'application/pdf');
    expect(await contentOf(storage)).toEqual({ size: CONTENT.length, content: CONTENT });
  });

  it('knows when it does not have a file', async () => {
    const storage = await make();
    expect(await storage.open(KEY)).toBeNull();
  });

  it('replaces nothing, and says so', async () => {
    const storage = await make();
    expect(await storage.store(KEY, CONTENT, 'application/pdf')).toBe(true);
    expect(await storage.store(KEY, Buffer.from('other'), 'application/pdf')).toBe(false);
    expect((await contentOf(storage))?.content).toEqual(CONTENT);
  });

  it('keeps one of two that come at the same time', async () => {
    const storage = await make();
    const both = [CONTENT, Buffer.from('other')];
    const kept = await Promise.all(both.map(file => storage.store(KEY, file, 'application/pdf')));
    expect(kept.toSorted()).toEqual([false, true]);
    expect((await contentOf(storage))?.content).toEqual(both[kept.indexOf(true)]);
  });

  it('stores a file once, and knows it when it comes again', async () => {
    const storage = await make();
    const store = (content: Buffer) => storeOnce(storage, KEY, content, 'application/pdf');
    expect(await store(CONTENT)).toBe(true);
    expect(await store(CONTENT)).toBe(true);
    expect(await store(Buffer.from('other'))).toBe(false);
    expect((await contentOf(storage))?.content).toEqual(CONTENT);
  });
});

describe('files in a folder', () => {
  it('are there once they are whole, and never as a part', async () => {
    const { path, storage } = await folder();
    const large = Buffer.alloc(64 * 2 ** 20, 'x');
    const storing = storage.store(KEY, large);
    let size: number | null | undefined;
    while (size === undefined) {
      const file = await storage.open(KEY);
      size = file?.size;
      await file?.body.cancel();
    }
    expect(size).toBe(large.length);
    expect(await storing).toBe(true);
    const files = await readdir(path, { recursive: true, withFileTypes: true });
    expect(files.filter(file => file.isFile()).map(({ name }) => name)).toEqual([
      KEY.split('/')[1],
    ]);
  });

  it.each<[string, (file: OpenedFile, reader: AbortController) => unknown]>([
    ['they were read', ({ body }) => new Response(body).bytes()],
    ['nobody read them', ({ body }) => body.cancel()],
    [
      'their reader stopped',
      async ({ body }) => {
        const reader = body.getReader();
        await reader.read();
        await reader.cancel();
      },
    ],
    ['their reader left', (_, reader) => reader.abort()],
  ])('are closed again when %s', async (_, end) => {
    const { storage } = await folder();
    await storage.store(KEY, Buffer.alloc(2 ** 20));
    handles.length = 0;
    const reader = new AbortController();
    const file = await storage.open(KEY, { signal: reader.signal });
    expect(handles.map(({ fd }) => fd)).toEqual([expect.any(Number)]);
    expect(handles[0]!.fd).toBeGreaterThan(0);
    await end(file!, reader);
    await vi.waitFor(() => expect(handles[0]!.fd).toBe(-1));
  });

  it('are closed again also when the disk cannot read them, and it says so', async () => {
    const { storage } = await folder();
    await storage.store(KEY, CONTENT);
    handles.length = 0;
    // A folder can be opened and not read, like a file on a damaged disk.
    const unreadable = await storage.open(dirname(KEY));
    await expect(new Response(unreadable!.body).bytes()).rejects.toThrow('EISDIR');
    await vi.waitFor(() => expect(handles.map(({ fd }) => fd)).toEqual([-1]));
  });

  it('are not taken for gone when their folder is, and no other one is started', async () => {
    const { path, storage } = await folder();
    await storage.store(KEY, CONTENT);
    await rename(path, `${path}-away`);
    onTestFinished(() => rename(`${path}-away`, path));
    await expect(storage.open(KEY)).rejects.toThrow('The folder for the files is not there');
    await expect(storage.store(KEY, CONTENT)).rejects.toThrow(
      'The folder for the files is not there',
    );
    await expect(readdir(path)).rejects.toThrow('ENOENT');
  });

  it('can be read by nobody else on the machine', async () => {
    const { path, storage } = await folder();
    await storage.store(KEY, CONTENT);
    const modeOf = async (name: string) => (await stat(join(path, name))).mode & 0o777;
    expect(await modeOf(KEY)).toBe(0o600);
    expect(await modeOf(dirname(KEY))).toBe(0o700);
  });

  it('says when a file could not be stored', async () => {
    const { storage } = await folder();
    await storage.store(KEY, CONTENT);
    await expect(storage.store(`${KEY}/1`, CONTENT)).rejects.toThrow();
  });

  it.each(['../outside', 'a/../../outside', '..', '.', ''])(
    'never leads out of the folder: %j',
    async key => {
      const { path, storage } = await folder();
      await writeFile(`${path}-outside`, 'secret');
      onTestFinished(() => rm(`${path}-outside`));
      const leadsOut = 'The name of the file leads out of its folder';
      await expect(storage.open(key)).rejects.toThrow(leadsOut);
      await expect(storage.store(key, CONTENT)).rejects.toThrow(leadsOut);
      expect(await readdir(path)).toEqual([]);
    },
  );
});

describe('files in Azure', () => {
  it('shows who the server is, and says what it stores', async () => {
    const { storage, requests, blobs, fetchImpl } = azure();
    await storage.store(KEY, CONTENT, 'application/pdf');

    const [tokenAddress, tokenInit] = fetchImpl.mock.calls[0]!;
    expect(String(tokenAddress)).toBe(
      'http://localhost:41/token?resource=https%3A%2F%2Fstorage.azure.com%2F&api-version=2019-08-01',
    );
    expect(new Headers(tokenInit?.headers).get('x-identity-header')).toBe(IDENTITY.header);

    expect(requests[0]!.url).toBe(`https://files.example.com/documents/${KEY}`);
    // The file and the token go nowhere else.
    expect(requests[0]!.redirect).toBe('error');
    expect(Object.fromEntries(requests[0]!.headers)).toMatchObject({
      authorization: 'Bearer token-1',
      'content-type': 'application/pdf',
      'if-none-match': '*',
      'x-ms-blob-type': 'BlockBlob',
    });
    expect([...blobs.values()][0]?.contentType).toBe('application/pdf');
  });

  it('asks for a token once, and for a new one before it ends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    let count = 0;
    const { storage, requests } = azure({
      token: () =>
        Response.json({
          access_token: `token-${++count}`,
          expires_on: String(Date.now() / 1000 + 3600),
        }),
    });
    const used = () => requests.splice(0).map(request => request.headers.get('authorization'));

    await Promise.all([storage.open(KEY), storage.open(KEY)]);
    vi.setSystemTime(Date.now() + 54 * 60_000);
    await storage.open(KEY);
    expect(used()).toEqual(['Bearer token-1', 'Bearer token-1', 'Bearer token-1']);

    vi.setSystemTime(Date.now() + 2 * 60_000);
    await storage.open(KEY);
    expect(used()).toEqual(['Bearer token-2']);
  });

  it('asks again after it got no token', async () => {
    let count = 0;
    const { storage } = azure({
      token: () =>
        ++count === 1
          ? new Response('no', { status: 500 })
          : Response.json({ access_token: 'a', expires_on: String(Date.now() / 1000 + 3600) }),
    });
    const refused = "This server's identity could not be shown to the storage";
    await expect(storage.open(KEY)).rejects.toThrow(refused);
    expect(await storage.open(KEY)).toBeNull();
  });

  it.each([{}, { access_token: 'a' }, { access_token: 'a', expires_on: '1' }])(
    'does not take for a token what is none: %j',
    async answer => {
      const { storage, requests } = azure({ token: () => Response.json(answer) });
      await expect(storage.open(KEY)).rejects.toThrow("This server's identity");
      expect(requests).toEqual([]);
    },
  );

  it('tries once more to store a file when the storage has trouble', async () => {
    const answers = [503, 201];
    const { storage, requests } = azure({
      storage: () => new Response(null, { status: answers.shift() }),
    });
    expect(await storage.store(KEY, CONTENT, 'application/pdf')).toBe(true);
    expect(requests).toHaveLength(2);
  });

  const REFUSALS: [number, string][] = [
    [403, 'AuthorizationPermissionMismatch'],
    [403, 'UnauthorizedBlobOverwrite'],
    [409, 'BlobAlreadyExists'],
    [409, 'BlobImmutableDueToPolicy'],
    [409, 'ContainerBeingDeleted'],
  ];

  it.each(REFUSALS)('looks whether a file is there when it may store none: %i %s', async (...no) => {
    const store = (there: () => Response) =>
      azure({
        storage: ({ method }) => (method === 'PUT' ? refused(...no) : there()),
      }).storage.store(KEY, CONTENT, 'application/pdf');
    expect(await store(() => new Response('a file'))).toBe(false);
    await expect(store(() => refused(404, 'BlobNotFound'))).rejects.toThrow(
      `The file could not be stored: the storage answered ${no[0]}`,
    );
  });

  it('knows its own file when only the answer got lost', async () => {
    const { answer } = azure();
    let count = 0;
    const { storage } = azure({
      storage: async request => {
        const response = await answer(request);
        if (++count === 1) {
          throw new TypeError('connection closed');
        }
        return response;
      },
    });
    expect(await storeOnce(storage, KEY, CONTENT, 'application/pdf')).toBe(true);
  });

  it.each([
    [403, 1],
    [500, 2],
  ])('says when a file could not be stored: %i', async (status, tries) => {
    const { storage, requests } = azure({ storage: () => new Response('no', { status }) });
    await expect(storage.store(KEY, CONTENT, 'application/pdf')).rejects.toThrow(
      `The file could not be stored: the storage answered ${status}`,
    );
    expect(requests.filter(({ method }) => method === 'PUT')).toHaveLength(tries);
  });

  it('are not taken for gone when their container is', async () => {
    const { storage } = azure({ storage: () => refused(404, 'ContainerNotFound') });
    await expect(storage.open(KEY)).rejects.toThrow(
      'The file could not be read: the storage answered 404',
    );
  });

  it('says when a file could not be read', async () => {
    const refusing = azure({ storage: () => new Response('no', { status: 403 }) });
    await expect(refusing.storage.open(KEY)).rejects.toThrow(
      'The file could not be read: the storage answered 403',
    );
    const silent = azure({
      storage: () => {
        throw new TypeError('no connection');
      },
    });
    await expect(silent.storage.open(KEY)).rejects.toThrow('The file storage did not answer');
  });

  it('ends the download when the reader has left', async () => {
    let signal: AbortSignal | undefined;
    const { storage } = azure({
      storage: request => {
        signal = request.signal;
        return new Response(new ReadableStream({ pull: () => new Promise(() => {}) }));
      },
    });
    const reader = new AbortController();
    const file = await storage.open(KEY, { signal: reader.signal });
    expect(file?.size).toBeNull();
    expect(signal?.aborted).toBe(false);
    reader.abort();
    expect(signal?.aborted).toBe(true);
  });
});
