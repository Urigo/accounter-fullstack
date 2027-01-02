import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { CloudinaryProvider } from '../../modules/app-providers/cloudinary.js';
import { setLogWriter } from '../../observability/log.js';
import { FolderStorage } from '../folder-storage.js';
import { openFile } from '../open-file.js';
import { kindOf, storeContent } from '../store-file.js';

/** Storing a file, and opening it again, in the storage that the server is set to. */

const OWNER = 'aa000000-0000-4000-8000-000000000001';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
/** How a JPEG begins. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff]);

async function inFolder(pagePicturesUrl: string | null = null) {
  const folder = await mkdtemp(join(tmpdir(), 'accounter-files-'));
  onTestFinished(() => rm(folder, { recursive: true }));
  return { folder, env: { fileStorage: { folder }, pagePicturesUrl } };
}

const noCloudinary = () => {
  throw new Error('Cloudinary was asked');
};

describe('storing a file', () => {
  it('goes to our own storage when there is one, under a name that nobody chose', async () => {
    const { folder, env } = await inFolder();
    const file = new File(['%PDF-1.7 made up'], '../../secret.pdf', { type: 'application/pdf' });
    const stored = await storeContent(env, noCloudinary, { file, ownerId: OWNER });

    expect(stored).toEqual({
      id: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/),
      storage: 'OWN',
      storageKey: `${OWNER}/${stored.id}`,
      fileUrl: null,
      imageUrl: null,
    });
    expect(await readdir(join(folder, OWNER))).toEqual([stored.id]);

    const kept = { ...stored, ownerId: OWNER, contentType: 'application/pdf' };
    const opened = await openFile(env, kept, null);
    expect(opened).toMatchObject({ size: 16, contentType: 'application/pdf' });
    expect(await new Response(opened!.body).text()).toBe('%PDF-1.7 made up');
  });

  it('goes to Cloudinary when there is none', async () => {
    const uploadInvoiceToCloudinary = vi.fn(async (_content: string, _ownerId: string) => ({
      fileUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.pdf',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',
    }));
    const cloudinary = () => ({ uploadInvoiceToCloudinary }) as unknown as CloudinaryProvider;
    // Cloudinary opens it for anybody, so it does not hear what the sender calls it either.
    const file = new File(['%PDF-'], 'a.pdf', { type: 'text/html' });

    expect(
      await storeContent({ fileStorage: null }, cloudinary, { file, ownerId: OWNER }),
    ).toEqual({
      id: null,
      storage: 'CLOUDINARY',
      storageKey: 'https://res.cloudinary.com/demo/image/upload/v1/a.pdf',
      fileUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.pdf',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',
    });
    expect(uploadInvoiceToCloudinary).toHaveBeenCalledWith(
      'data:application/pdf;base64,JVBERi0=',
      OWNER,
    );
  });
});

describe('what a file is', () => {
  it('is what its first bytes say, whatever it was called', () => {
    expect(kindOf(PNG, 'text/html')).toBe('image/png');
    expect(kindOf(PNG, '')).toBe('image/png');
  });

  it('is what it was called when they say nothing', () => {
    expect(kindOf(new Uint8Array([1, 2]), 'IMAGE/GIF')).toBe('image/gif');
    expect(kindOf(new Uint8Array(), '')).toBeNull();
  });
});

describe('opening a file of our own storage', () => {
  const OURS = {
    ownerId: OWNER,
    storage: 'OWN',
    storageKey: `${OWNER}/a`,
    contentType: null,
  } as const;

  it('shows a photo as its only page where nobody draws pictures', async () => {
    const { env } = await inFolder();
    const stored = await storeContent(env, noCloudinary, { file: new Blob([PNG]), ownerId: OWNER });
    const photo = { ...stored, ownerId: OWNER, contentType: 'image/png' };
    const page = await openFile(env, photo, 1);
    expect(await new Response(page!.body).bytes()).toEqual(PNG);
    expect(page!.contentType).toBe('image/png');
    expect(await openFile(env, photo, 2)).toBeNull();
    // A PDF is no picture of its first page.
    expect(await openFile(env, { ...photo, contentType: 'application/pdf' }, 1)).toBeNull();
  });

  it('knows when the file is not there', async () => {
    const { env } = await inFolder();
    const missing = { ...OURS, storageKey: `${OWNER}/none` };
    expect(await openFile(env, missing, null)).toBeNull();
  });

  it('does not take a server without the storage for a file that is gone', async () => {
    await expect(
      openFile({ fileStorage: null, pagePicturesUrl: null }, OURS, null),
    ).rejects.toThrow('The file is in a storage that this server is not set up for');
  });
});

describe('a picture of a page of a file of our own storage', () => {
  let lines: Record<string, unknown>[];
  beforeEach(() => {
    lines = [];
    setLogWriter(line => void lines.push(JSON.parse(line)));
  });
  afterEach(() => setLogWriter());

  /** A stored PDF of two pages, and a stand-in for the service that draws them. */
  async function drawn({ file = new File(['%PDF-1.7 two pages'], 'a.pdf') } = {}) {
    const { folder, env } = await inFolder('http://pictures.test:4010');
    const stored = await storeContent(env, noCloudinary, { file, ownerId: OWNER });
    const asked: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>(async (address, init) => {
      const { pathname } = new URL(String(address));
      asked.push(`${pathname} of ${Buffer.from(init?.body as ArrayBuffer).toString()}`);
      const page = Number(pathname.split('/').pop());
      return page > 2
        ? Response.json({ error: 'NO_SUCH_PAGE' }, { status: 404 })
        : new Response(new Blob([JPEG, `picture ${asked.length} of page ${page}`]));
    });
    const open = async (page: number) => {
      const opened = await openFile(
        env,
        { ...stored, ownerId: OWNER, contentType: file.type || 'application/pdf' },
        page,
        { fetchImpl },
      );
      if (!opened) {
        return null;
      }
      const picture = await new Response(opened.body).bytes();
      expect(opened).toMatchObject({ contentType: 'image/jpeg', size: picture.length });
      expect(picture.subarray(0, 3)).toEqual(JPEG);
      return Buffer.from(picture.subarray(3)).toString();
    };
    return { folder, stored, asked, fetchImpl, open };
  }

  it('is drawn once, and then kept beside the file', async () => {
    const { folder, stored, asked, open } = await drawn();
    expect(await open(1)).toBe('picture 1 of page 1');
    expect(await open(1)).toBe('picture 1 of page 1');
    expect(await open(2)).toBe('picture 2 of page 2');
    expect(asked).toEqual([
      '/pages/1 of %PDF-1.7 two pages',
      '/pages/2 of %PDF-1.7 two pages',
    ]);
    expect(await readdir(join(folder, 'pictures/1', stored.storageKey))).toEqual(['1', '2']);
  });

  it('is not there past the last page', async () => {
    const { open } = await drawn();
    expect(await open(3)).toBeNull();
  });

  it('is shown to two people who look at the same time', async () => {
    const { open } = await drawn();
    const both = await Promise.all([open(1), open(1)]);
    expect(both).toEqual([
      expect.stringMatching(/^picture \d of page 1$/),
      expect.stringMatching(/^picture \d of page 1$/),
    ]);
  });

  it('is shown also when it cannot be kept, and the log says so', async () => {
    const { stored, open } = await drawn();
    const store = vi.spyOn(FolderStorage.prototype, 'store');
    onTestFinished(() => store.mockRestore());
    store.mockRejectedValueOnce(new Error('the disk is full'));
    expect(await open(1)).toBe('picture 1 of page 1');
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'warn',
        msg: 'picture-not-kept',
        storageKey: stored.storageKey,
        page: 1,
        error: expect.objectContaining({ message: 'the disk is full' }),
      }),
    ]);
    expect(await open(1)).toBe('picture 2 of page 1');
    expect(await open(1)).toBe('picture 2 of page 1');
  });

  /** A photo, where the service that draws pages answers like this. */
  async function photoWhere(fetchImpl: typeof fetch) {
    const { env } = await inFolder('http://pictures.test:4010');
    const stored = await storeContent(env, noCloudinary, { file: new Blob([PNG]), ownerId: OWNER });
    const open = (page: number, contentType = 'image/png', signal?: AbortSignal) =>
      openFile(env, { ...stored, ownerId: OWNER, contentType }, page, { fetchImpl, signal });
    return { storageKey: stored.storageKey, open };
  }

  it('of a photo is smaller than the photo, which is shown when it cannot be drawn', async () => {
    const photo = new File([PNG], 'a.png', { type: 'image/png' });
    expect(await (await drawn({ file: photo })).open(1)).toBe('picture 1 of page 1');

    const { open } = await photoWhere(async () =>
      Response.json({ error: 'DAMAGED' }, { status: 422 }),
    );
    const shown = await open(1);
    expect(shown?.contentType).toBe('image/png');
    expect(await new Response(shown!.body).bytes()).toEqual(PNG);
    expect(await open(2)).toBeNull();
    expect(lines).toEqual([]);
  });

  it('of a photo is the photo while the service does not answer, and the log says so', async () => {
    const { storageKey, open } = await photoWhere(() => Promise.reject(new TypeError('no route')));
    const shown = await open(1);
    expect(shown?.contentType).toBe('image/png');
    expect(await new Response(shown!.body).bytes()).toEqual(PNG);
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'warn',
        msg: 'picture-not-drawn',
        storageKey,
        page: 1,
        error: expect.objectContaining({
          message: 'The service that draws pages did not answer',
        }),
      }),
    ]);
    // Nothing else stands in for a page, and nobody is left to look once the reader has left.
    await expect(open(2)).rejects.toThrow('The service that draws pages did not answer');
    await expect(open(1, 'application/pdf')).rejects.toThrow('did not answer');
    await expect(open(1, 'image/png', AbortSignal.abort())).rejects.toThrow();
    expect(lines).toHaveLength(1);
  });
});
