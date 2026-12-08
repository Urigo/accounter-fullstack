import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { fetchRemoteDocument } from '../../helpers/fetch-remote-document.helper.js';
import {
  uploadDocumentsToCharge,
  type DocumentSource,
} from '../../helpers/upload-to-charge.helper.js';
import { documentsResolvers } from '../documents.resolver.js';

/**
 * The direct-upload flow: `createDocumentUploadTarget` signs an upload for the request's business,
 * and `batchUploadDocumentsFromUrls` attaches the stored file without storing it again, and only
 * for that business. Signing and URL parsing are covered in `agent-upload.helper.test.ts`; what
 * lives here is which business the resolvers scope to and how each URL becomes a source.
 */

// See reprocess-document-ocr.test.ts: the Green Invoice client needs a build step.
vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

vi.mock('../../helpers/upload-to-charge.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  uploadDocumentsToCharge: vi.fn(async () => []),
}));

vi.mock('../../helpers/fetch-remote-document.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  fetchRemoteDocument: vi.fn(async () => new File(['%PDF-'], 'a.pdf')),
}));

const CLOUD = 'demo-cloud';
const BUSINESS = 'bb000000-0000-4000-8000-000000000001';
const OTHER_BUSINESS = 'bb000000-0000-4000-8000-000000000002';
const CHARGE_ID = 'cc000000-0000-4000-8000-000000000001';
const UPLOAD = `https://res.cloudinary.com/${CLOUD}/image/upload/agent-uploads/${BUSINESS}/aa000000-0000-4000-8000-000000000001.pdf`;

function injectorWith({ configured = true } = {}): Injector {
  const cloudinary = {
    cloudName: configured ? CLOUD : undefined,
    getSignedUploadAccount: () =>
      configured ? { cloudName: CLOUD, apiKey: 'key', sign: () => 'signature' } : undefined,
  };
  return {
    get: (token: unknown) => {
      if (token === CloudinaryProvider) return cloudinary;
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: async () => ({ ownerId: BUSINESS }) };
      }
      throw new Error(`unexpected provider ${String(token)}`);
    },
  } as unknown as Injector;
}

function callMutation(name: string, args: unknown, injector: Injector) {
  const resolver = (documentsResolvers.Mutation as Record<string, unknown>)[name];
  return (
    resolver as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, args, { injector }, {});
}

beforeEach(() => {
  vi.mocked(uploadDocumentsToCharge).mockClear();
  vi.mocked(fetchRemoteDocument).mockClear();
});

describe('Mutation.createDocumentUploadTarget', () => {
  it("signs an upload into the request's business folder", async () => {
    const result = (await callMutation(
      'createDocumentUploadTarget',
      { contentType: 'application/pdf', filePath: '/tmp/a.pdf' },
      injectorWith(),
    )) as { fileUrl: string; curlCommand: string };

    expect(result.fileUrl).toMatch(
      new RegExp(`^https://res\\.cloudinary\\.com/${CLOUD}/image/upload/agent-uploads/${BUSINESS}/[0-9a-f-]{36}\\.pdf$`),
    );
    expect(result.curlCommand).toContain('/tmp/a.pdf');
  });

  it('answers an unsupported type with a CommonError that lists the accepted ones', async () => {
    const result = await callMutation(
      'createDocumentUploadTarget',
      { contentType: 'text/html' },
      injectorWith(),
    );

    expect(result).toEqual({
      __typename: 'CommonError',
      message: expect.stringContaining('application/pdf'),
    });
  });

  it('answers with a CommonError when file storage is not configured', async () => {
    const result = await callMutation(
      'createDocumentUploadTarget',
      { contentType: 'application/pdf' },
      injectorWith({ configured: false }),
    );

    expect(result).toEqual({
      __typename: 'CommonError',
      message: expect.stringContaining('not configured'),
    });
  });
});

describe('Mutation.batchUploadDocumentsFromUrls with direct uploads', () => {
  async function sourcesFor(urls: string[], options?: { configured?: boolean }) {
    await callMutation(
      'batchUploadDocumentsFromUrls',
      { urls, chargeId: CHARGE_ID, isSensitive: false },
      injectorWith(options),
    );
    const [, args] = vi.mocked(uploadDocumentsToCharge).mock.calls[0]!;
    return args.sources as DocumentSource[];
  }

  it("reuses the business's own upload instead of storing it again", async () => {
    const [source] = await sourcesFor([UPLOAD]);

    expect(source!.storedFileUrl).toBe(UPLOAD);
    await source!.load();
    expect(fetchRemoteDocument).toHaveBeenCalledWith(UPLOAD);
  });

  it("fails the position of another business's upload without fetching it", async () => {
    const [own, foreign] = await sourcesFor([UPLOAD, UPLOAD.replace(BUSINESS, OTHER_BUSINESS)]);

    expect(own!.storedFileUrl).toBe(UPLOAD);
    expect(foreign!.storedFileUrl).toBeUndefined();
    await expect(foreign!.load()).rejects.toThrow('uploaded for another business');
    expect(fetchRemoteDocument).not.toHaveBeenCalled();
  });

  it('fetches and stores any other URL as before', async () => {
    const [source] = await sourcesFor(['https://example.com/invoice.pdf']);

    expect(source!.storedFileUrl).toBeUndefined();
    await source!.load();
    expect(fetchRemoteDocument).toHaveBeenCalledWith('https://example.com/invoice.pdf');
  });
});
