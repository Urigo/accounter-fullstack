import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../../shared/types/index.js';
import { MAX_REMOTE_DOCUMENT_BYTES } from '../../../documents/helpers/fetch-remote-document.helper.js';
import { GoogleDriveProvider } from '../google-drive.provider.js';

const FILE_URL = 'https://drive.google.com/file/d/file-1/view';
const FOLDER_URL = 'https://drive.google.com/drive/folders/folder-1/?usp=sharing';
const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n% test');

const FILE = {
  kind: 'drive#file',
  id: 'file-1',
  name: 'invoice.pdf',
  mimeType: 'application/pdf',
};

function createProvider(apiKey: string | null = 'test-key') {
  const env = apiKey === null ? {} : { googleDrive: { driveApiKey: apiKey } };
  return new GoogleDriveProvider(env as unknown as Environment);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function bytes(
  body: BodyInit,
  contentType: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': contentType, ...extraHeaders },
  });
}

function metadataFetch(download: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.hostname === 'www.googleapis.com') {
      return json(FILE);
    }
    if (url.hostname === 'drive.google.com') {
      return download();
    }
    throw new Error(`unexpected fetch ${url.toString()}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function folderFetch(
  pages: Array<{ body: unknown; status?: number }>,
  downloads: Record<string, Uint8Array<ArrayBuffer>> = {},
) {
  let pageIndex = 0;
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.hostname === 'www.googleapis.com') {
      const page = pages[pageIndex++] ?? { body: { files: [] } };
      return json(page.body, page.status ?? 200);
    }
    if (url.hostname === 'drive.google.com') {
      const id = url.searchParams.get('id') ?? '';
      return bytes(downloads[id] ?? PDF_BYTES, 'application/pdf');
    }
    throw new Error(`unexpected fetch ${url.toString()}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GoogleDriveProvider configuration', () => {
  it('fails fast when GOOGLE_DRIVE_API_KEY is missing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(createProvider(null).fetchFileFromUrl(FILE_URL)).rejects.toThrow(
      /GOOGLE_DRIVE_API_KEY/,
    );
    await expect(
      createProvider(null).fetchFilesFromSharedFolder(FOLDER_URL),
    ).rejects.toThrow(/Google Drive is not configured/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('GoogleDriveProvider.fetchFileFromUrl downloads', () => {
  it('returns a File with the sniffed type for a valid PDF', async () => {
    metadataFetch(() => bytes(PDF_BYTES, 'application/pdf'));

    const file = await createProvider().fetchFileFromUrl(FILE_URL);

    expect(file.name).toBe('invoice.pdf');
    expect(file.type).toBe('application/pdf');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF_BYTES);
  });

  it('accepts application/octet-stream when the body is a PDF', async () => {
    metadataFetch(() => bytes(PDF_BYTES, 'application/octet-stream'));

    const file = await createProvider().fetchFileFromUrl(FILE_URL);

    expect(file.type).toBe('application/pdf');
  });

  it('rejects a non-2xx download response', async () => {
    metadataFetch(() => json({ error: 'forbidden' }, 503));

    await expect(createProvider().fetchFileFromUrl(FILE_URL)).rejects.toThrow(
      /HTTP 503 for file="invoice\.pdf".*Anyone with the link/,
    );
  });

  it.each(['text/html; charset=utf-8', 'application/zip'])(
    'rejects an unexpected response content type (%s)',
    async contentType => {
      metadataFetch(() =>
        bytes('<html>sign in</html>', contentType),
      );

      await expect(createProvider().fetchFileFromUrl(FILE_URL)).rejects.toThrow(
        /unexpected content type.*expected a PDF or an image.*Anyone with the link/,
      );
    },
  );

  it('rejects an allowlisted content-type whose bytes are HTML', async () => {
    metadataFetch(() => bytes('<html>sign in</html>', 'application/pdf'));

    await expect(createProvider().fetchFileFromUrl(FILE_URL)).rejects.toThrow(
      /not a PDF or a supported image.*Anyone with the link/,
    );
  });

  it('rejects a body whose declared content-length is over the limit', async () => {
    metadataFetch(() =>
      bytes(PDF_BYTES, 'application/pdf', {
        'content-length': String(MAX_REMOTE_DOCUMENT_BYTES + 1),
      }),
    );

    await expect(createProvider().fetchFileFromUrl(FILE_URL)).rejects.toThrow(
      /over the 25MB limit.*Anyone with the link/,
    );
  });

  it('rejects a streamed body over the limit without a content-length', async () => {
    metadataFetch(() =>
      bytes(new Uint8Array(MAX_REMOTE_DOCUMENT_BYTES + 1), 'application/pdf'),
    );

    await expect(createProvider().fetchFileFromUrl(FILE_URL)).rejects.toThrow(
      /over the 25MB limit.*Anyone with the link/,
    );
  });

  it('rejects an empty download body', async () => {
    metadataFetch(() => bytes(new Uint8Array(0), 'application/pdf'));

    await expect(createProvider().fetchFileFromUrl(FILE_URL)).rejects.toThrow(
      /empty file.*Anyone with the link/,
    );
  });
});

describe('GoogleDriveProvider.fetchFilesFromSharedFolder', () => {
  it('pages through every result, filters types, and excludes trashed files', async () => {
    const fetchMock = folderFetch(
      [
        {
          body: {
            files: [
              FILE,
              { ...FILE, id: 'notes', name: 'notes.txt', mimeType: 'text/plain' },
            ],
            nextPageToken: 'page-2',
          },
        },
        {
          body: {
            files: [{ ...FILE, id: 'file-2', name: 'second.pdf' }],
          },
        },
      ],
      { 'file-2': PDF_BYTES },
    );

    const files = await createProvider().fetchFilesFromSharedFolder(FOLDER_URL);

    expect(files.map(file => file.name)).toEqual(['invoice.pdf', 'second.pdf']);

    const listingUrls = fetchMock.mock.calls
      .map(([input]) =>
        new URL(input instanceof Request ? input.url : input.toString()),
      )
      .filter(url => url.hostname === 'www.googleapis.com');
    expect(listingUrls).toHaveLength(2);

    expect(listingUrls[0].searchParams.get('q')).toBe(
      "'folder-1' in parents and trashed = false",
    );
    expect(listingUrls[0].searchParams.get('key')).toBe('test-key');
    expect(listingUrls[0].searchParams.get('pageSize')).toBe('1000');
    expect(listingUrls[0].searchParams.get('fields')).toContain('nextPageToken');
    expect(listingUrls[0].searchParams.get('pageToken')).toBeNull();
    expect(listingUrls[1].searchParams.get('pageToken')).toBe('page-2');
    expect(listingUrls[1].searchParams.get('q')).toBe(
      "'folder-1' in parents and trashed = false",
    );
  });

  it('turns a folder listing HTTP error into a readable message', async () => {
    folderFetch([{ status: 403, body: { error: { message: 'forbidden' } } }]);

    await expect(
      createProvider().fetchFilesFromSharedFolder(FOLDER_URL),
    ).rejects.toThrow(
      /HTTP 403 while listing the shared folder.*Anyone with the link/,
    );
  });

  it('rejects an invalid folder URL before calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      createProvider().fetchFilesFromSharedFolder('https://drive.google.com/drive/u/0/recent'),
    ).rejects.toThrow(/Invalid Google Drive URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a repeated page token instead of looping forever', async () => {
    folderFetch([
      { body: { files: [], nextPageToken: 'same-token' } },
      { body: { files: [], nextPageToken: 'same-token' } },
    ]);

    await expect(
      createProvider().fetchFilesFromSharedFolder(FOLDER_URL),
    ).rejects.toThrow(/same page token repeatedly/);
  });
});
