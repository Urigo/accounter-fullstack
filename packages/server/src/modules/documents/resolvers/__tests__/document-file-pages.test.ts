import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { DocumentsProvider } from '../../providers/documents.provider.js';
import { FilesProvider, type ListedFile } from '../../providers/files.provider.js';
import { documentsResolvers } from '../documents.resolver.js';

// The resolver module pulls in the Green Invoice client, whose generated mesh artifacts only exist
// after `yarn build:tools`. Nothing here touches it.
vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

const DOCUMENT_ID = 'dd000000-0000-4000-8000-000000000001';
const STORED = 'https://res.cloudinary.com/demo-cloud/image/upload/v1/abc.pdf';

type Row = { file_url: string | null; image_url: string | null; file_id?: string };

function ask(document: Row | undefined, file: Partial<ListedFile> | null = null) {
  const releaseIdleConnection = vi.fn();
  const injector = {
    get: (token: unknown) => {
      if (token === DocumentsProvider) {
        return { getDocumentsByIdLoader: { load: async () => document } };
      }
      if (token === CloudinaryProvider) {
        return {
          cloudName: 'demo-cloud',
          pageImageUrl: ({ publicId }: { publicId: string }, page: number) =>
            `https://storage.test/${publicId}/${page}`,
        };
      }
      if (token === TenantAwareDBClient) {
        return { releaseIdleConnection };
      }
      if (token === FilesProvider) {
        return { find: async (id: string) => (id === document?.file_id ? file : null) };
      }
      throw new Error('Unexpected provider');
    },
  } as unknown as Injector;
  const resolver = documentsResolvers.Query!.documentFilePages as unknown as (
    parent: object,
    args: { documentId: string; fromPage?: number | null; count?: number | null },
    context: { injector: Injector },
  ) => Promise<unknown>;
  return {
    releaseIdleConnection,
    answer: resolver({}, { documentId: DOCUMENT_ID, fromPage: 1, count: 1 }, { injector }),
  };
}

describe('Query.documentFilePages', () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  afterEach(() => {
    fetchMock.mockReset();
  });

  it('is null for a document outside the read scope, and fetches nothing', async () => {
    await expect(ask(undefined).answer).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says when the document has no file', async () => {
    await expect(ask({ file_url: null, image_url: null }).answer).rejects.toThrow(
      'This document has no file.',
    );
  });

  it('never fetches an address that is not our file storage', async () => {
    await expect(
      ask({ file_url: 'http://169.254.169.254/latest/meta-data', image_url: null }).answer,
    ).rejects.toThrow("not in Accounter's file storage");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('has the pages drawn of a file that the server keeps itself', async () => {
    const draw = vi.fn(async () => ({ picture: new Uint8Array(Buffer.from('jpeg')), pages: 1 }));
    // Issued documents show an address at the invoicing provider. The file is our own copy.
    const document = { file_url: 'https://invoicing.test/1', image_url: null, file_id: 'file-1' };
    const { answer, releaseIdleConnection } = ask(document, { storage: 'OWN', draw });
    await expect(answer).resolves.toEqual({
      pages: [{ page: 1, image: `data:image/jpeg;base64,${btoa('jpeg')}` }],
      nextPage: null,
      totalPages: 1,
    });
    expect(draw.mock.calls).toEqual([[1]]);
    expect(releaseIdleConnection.mock.invocationCallOrder[0]).toBeLessThan(
      draw.mock.invocationCallOrder[0]!,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still has Cloudinary draw a file that is there', async () => {
    const draw = vi.fn();
    const document = { file_url: STORED, image_url: null, file_id: 'file-1' };
    fetchMock.mockResolvedValue(new Response('no', { status: 500 }));
    await expect(ask(document, { storage: 'CLOUDINARY', draw }).answer).rejects.toThrow(
      'file storage answered 500',
    );
    expect(draw).not.toHaveBeenCalled();
  });

  it('reads the pages, with the database connection given back first', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/1')
        ? new Response('jpeg', { headers: { 'content-type': 'image/jpeg' } })
        : new Response(null, {
            status: 400,
            headers: { 'x-cld-error': 'Image only has 1 pages and page 2 requested' },
          }),
    );
    const { answer, releaseIdleConnection } = ask({ file_url: STORED, image_url: null });
    await expect(answer).resolves.toEqual({
      pages: [{ page: 1, image: `data:image/jpeg;base64,${btoa('jpeg')}` }],
      nextPage: null,
      totalPages: 1,
    });
    expect(releaseIdleConnection.mock.invocationCallOrder[0]).toBeLessThan(
      fetchMock.mock.invocationCallOrder[0]!,
    );
  });
});
