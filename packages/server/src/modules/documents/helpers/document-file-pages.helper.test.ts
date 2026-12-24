import { v2 as cloudinary } from 'cloudinary';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../shared/types/index.js';
import { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import {
  DocumentFileError,
  MAX_FILE_PAGES_BASE64,
  readDocumentFilePages,
  storedFileOf,
} from './document-file-pages.helper.js';

const CLOUD = 'demo-cloud';
const OWNER = 'bb000000-0000-4000-8000-000000000001';
const at = (path: string, host = 'res.cloudinary.com') => `https://${host}/${path}`;

describe('storedFileOf', () => {
  const file = (publicId: string, version?: string, cloudName = CLOUD, sign = true) => ({
    cloudName,
    publicId,
    ...(version ? { version } : {}),
    sign,
  });

  it.each([
    [at(`${CLOUD}/image/upload/v17/${OWNER}/abc123.pdf`), file(`${OWNER}/abc123`, '17')],
    [`http://res.cloudinary.com/${CLOUD}/image/upload/v17/abc123.pdf`, file('abc123', '17')],
    [
      at(`${CLOUD}/image/upload/${OWNER}/agent-uploads/${OWNER}.pdf`),
      file(`${OWNER}/agent-uploads/${OWNER}`),
    ],
  ])('reads our own file out of %s', (url, expected) => {
    expect(storedFileOf([url], CLOUD)).toEqual(expected);
  });

  it('reads a file of an earlier account, without signing for it', () => {
    const url = at('older-account/image/upload/v17/1001_abc.jpg');
    const expected = file('1001_abc', '17', 'older-account', false);
    expect(storedFileOf([url], CLOUD)).toEqual(expected);
    expect(storedFileOf([url], undefined)).toEqual(expected);
  });

  it('takes the stored copy of a file whose original is elsewhere', () => {
    expect(
      storedFileOf(
        ['https://invoicing.example.com/d/1', at(`${CLOUD}/image/upload/v1/abc.jpg`)],
        CLOUD,
      ),
    ).toEqual(file('abc', '1'));
  });

  it('never signs what could be read as a transformation', () => {
    expect(storedFileOf([at(`${CLOUD}/image/upload/w_100/v1/abc.pdf`)], CLOUD)?.sign).toBe(false);
  });

  it.each([
    ['another host', at(`${CLOUD}/image/upload/v1/abc.pdf`, 'files.example.com')],
    [
      'a host that only starts like Cloudinary',
      at(`${CLOUD}/image/upload/v1/abc.pdf`, 'res.cloudinary.com.example.com'),
    ],
    ['another port', at(`${CLOUD}/image/upload/v1/abc.pdf`, 'res.cloudinary.com:8080')],
    ['a private file', at(`${CLOUD}/image/private/v1/abc.pdf`)],
    ['a file that is not a picture or PDF', at(`${CLOUD}/raw/upload/v1/abc.zip`)],
    ['a remote fetch', at(`${CLOUD}/image/fetch/https://example.com/a.png`)],
    [
      'an overlay fetched from elsewhere',
      at(`${CLOUD}/image/upload/l_fetch:aHR0cHM6Ly9leGFtcGxlLmNvbQ/abc.pdf`),
    ],
    ['an encoded path', at(`${CLOUD}/image/upload/v1/w%5F100/abc.pdf`)],
    ['a link to an email', 'https://mail.example.com/#inbox/abc'],
    ['not an address', 'abc.pdf'],
  ])('refuses %s', (_, url) => {
    expect(storedFileOf([url], CLOUD)).toBeNull();
  });
});

describe('pageImageUrl', () => {
  afterEach(() => {
    cloudinary.config(true);
  });

  const pathOf = (stored: Parameters<CloudinaryProvider['pageImageUrl']>[0], page: number) => {
    const provider = new CloudinaryProvider({
      cloudinary: { name: CLOUD, apiKey: '1', apiSecret: 'not-a-real-secret' },
    } as unknown as Environment);
    const url = new URL(provider.pageImageUrl(stored, page));
    expect(url.origin).toBe('https://res.cloudinary.com');
    return url.pathname;
  };

  it('asks for one page of our own file as a signed JPEG', () => {
    const stored = { cloudName: CLOUD, publicId: `${OWNER}/abc`, version: '17', sign: true };
    expect(pathOf(stored, 2)).toMatch(
      new RegExp(`^/${CLOUD}/image/upload/s--[\\w-]{8}--/[^/]*pg_2[^/]*/v17/${OWNER}/abc\\.jpg$`),
    );
  });

  it('asks another account unsigned', () => {
    const stored = { cloudName: 'older-account', publicId: '1001_abc', version: '17', sign: false };
    expect(pathOf(stored, 1)).toMatch(
      /^\/older-account\/image\/upload\/[^/]*pg_1[^/]*\/v17\/1001_abc\.jpg$/,
    );
  });
});

/** A stored file of some pages, each page a JPEG of `size` bytes. */
function storage(total: number, { size = 3, broken = [] as number[] } = {}) {
  const asked: string[] = [];
  const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
    const page = Number(String(input).split('/').pop());
    asked.push(`${init?.method} ${page}`);
    if (broken.includes(page)) {
      return new Response(null, { status: 503 });
    }
    if (page > total) {
      return new Response(null, {
        status: 400,
        headers: {
          'x-cld-error': `Image only has ${total} pages and page ${page} requested`,
        },
      });
    }
    return new Response(init?.method === 'HEAD' ? null : new Uint8Array(size).fill(page), {
      headers: { 'content-type': 'image/jpeg' },
    });
  });
  const read = (fromPage: number, count: number) =>
    readDocumentFilePages({
      fromPage,
      count,
      pageUrl: page => `https://storage.test/${page}`,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  return { asked, read };
}

describe('readDocumentFilePages', () => {
  it('returns a one-page file whole, and says it is whole', async () => {
    const result = await storage(1).read(1, 3);
    expect(result).toEqual({
      pages: [
        { page: 1, image: `data:image/jpeg;base64,${Buffer.from([1, 1, 1]).toString('base64')}` },
      ],
      nextPage: null,
      totalPages: 1,
    });
  });

  it('does not point past the end when the pages asked for are exactly the last', async () => {
    const result = await storage(3).read(1, 3);
    expect(result.pages.map(({ page }) => page)).toEqual([1, 2, 3]);
    expect(result).toMatchObject({ nextPage: null, totalPages: 3 });
  });

  it('says where to continue in a longer file, and only checks that the next page exists', async () => {
    const file = storage(9);
    const result = await file.read(4, 2);
    expect(result.pages.map(({ page }) => page)).toEqual([4, 5]);
    expect(result).toMatchObject({ nextPage: 6, totalPages: null });
    expect(file.asked.toSorted()).toEqual(['GET 4', 'GET 5', 'HEAD 6']);
  });

  it('returns no pages, and the length, past the end', async () => {
    expect(await storage(2).read(7, 1)).toEqual({ pages: [], nextPage: null, totalPages: 2 });
  });

  it('stops before the pictures get too large for a result, but always returns one', async () => {
    const half = Math.ceil((MAX_FILE_PAGES_BASE64 * 0.75) / 2);
    const two = await storage(5, { size: Math.floor(half * 0.9) }).read(1, 4);
    expect(two.pages.map(({ page }) => page)).toEqual([1, 2]);
    expect(two.nextPage).toBe(3);

    const huge = await storage(2, { size: MAX_FILE_PAGES_BASE64 }).read(1, 2);
    expect(huge.pages.map(({ page }) => page)).toEqual([1]);
    expect(huge.nextPage).toBe(2);
  });

  it('keeps the pages before one that could not be read, and fails when there are none', async () => {
    const result = await storage(3, { broken: [2] }).read(1, 3);
    expect(result.pages.map(({ page }) => page)).toEqual([1]);
    expect(result.nextPage).toBe(2);

    await expect(storage(3, { broken: [1] }).read(1, 1)).rejects.toThrow(
      "Page 1 of the document's file could not be read: file storage answered 503.",
    );
  });

  it.each([
    [0, 1],
    [1.5, 1],
    [1, 0],
    [1, 6],
  ])('refuses page %s, count %s without asking storage', async (fromPage, count) => {
    const file = storage(3);
    await expect(file.read(fromPage, count)).rejects.toThrow(DocumentFileError);
    expect(file.asked).toEqual([]);
  });
});
