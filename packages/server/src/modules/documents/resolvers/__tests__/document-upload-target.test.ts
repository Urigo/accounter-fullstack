import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { fetchRemoteDocument } from '../../helpers/fetch-remote-document.helper.js';
import {
  uploadDocumentsToCharge,
  type DocumentSource,
} from '../../helpers/upload-to-charge.helper.js';
import { FilesProvider, type ListedFile } from '../../providers/files.provider.js';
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
const UPLOAD = `https://res.cloudinary.com/${CLOUD}/image/upload/${BUSINESS}/agent-uploads/aa000000-0000-4000-8000-000000000001.pdf`;
/** The address that Accounter shows for a file of another document, and where the storage has it. */
const SHOWN = 'https://api.example.com/files/0197f0a0-1111-7000-8000-000000000001';
const KEPT: ListedFile = {
  id: '0197f0a0-1111-7000-8000-000000000001',
  ownerId: BUSINESS,
  storage: 'OWN',
  storageKey: `${BUSINESS}/0197f0a0-1111-7000-8000-000000000001`,
  load: async () => new File(['kept'], 'Invoice 17.pdf', { type: 'application/pdf' }),
  draw: async () => null,
};
const ADDRESS = {
  uploadUrl: `${SHOWN}?upload=signed`,
  fileUrl: SHOWN,
  expiresAt: new Date('2027-01-02T01:00:00Z'),
};

/**
 * `own`: what the server answers that keeps files itself, when asked for an address to send one to.
 * `hasMoved`: whether it has the file of `UPLOAD` by now.
 */
function injectorWith({
  configured = true,
  own = async () => null,
  hasMoved = false,
}: {
  configured?: boolean;
  own?: FilesProvider['addressForUpload'];
  hasMoved?: boolean;
} = {}): Injector {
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
      if (token === FilesProvider) {
        return {
          fileIdIn: (address: string) => /^https:\/\/api\.example\.com\/files\/(.+)$/.exec(address)?.[1],
          findForReader: async (fileId: string) => (SHOWN.endsWith(fileId) ? KEPT : null),
          findMoved: async ({ ownerId, address }: { ownerId: string; address: string }) =>
            hasMoved && ownerId === BUSINESS && address === UPLOAD ? KEPT : null,
          addressForUpload: own,
        };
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
      new RegExp(`^https://res\\.cloudinary\\.com/${CLOUD}/image/upload/${BUSINESS}/agent-uploads/[0-9a-f-]{36}\\.pdf$`),
    );
    expect(result.curlCommand).toContain('/tmp/a.pdf');
  });

  it('gives an address of the server itself when that keeps the files', async () => {
    const own = vi.fn<FilesProvider['addressForUpload']>(async () => ADDRESS);
    const result = await callMutation(
      'createDocumentUploadTarget',
      { contentType: 'image/JPG', filePath: '/tmp/a.jpg' },
      injectorWith({ configured: false, own }),
    );

    expect(own).toHaveBeenCalledWith({ ownerId: BUSINESS, contentType: 'image/jpeg' });
    expect(result).toMatchObject({
      ...ADDRESS,
      fields: [],
      curlCommand: expect.stringContaining('/tmp/a.jpg'),
    });
  });

  it('answers an unsupported type with a CommonError that lists the accepted ones', async () => {
    const own = vi.fn<FilesProvider['addressForUpload']>(async () => ADDRESS);
    const result = await callMutation(
      'createDocumentUploadTarget',
      { contentType: 'text/html' },
      injectorWith({ own }),
    );

    expect(result).toEqual({
      __typename: 'CommonError',
      message: expect.stringContaining('application/pdf'),
    });
    expect(own).not.toHaveBeenCalled();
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
  async function sourcesFor(urls: string[], options?: Parameters<typeof injectorWith>[0]) {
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

    expect(source!.inStorage).toEqual({ storage: 'CLOUDINARY', storageKey: UPLOAD });
    await source!.load();
    expect(fetchRemoteDocument).toHaveBeenCalledWith(UPLOAD);
  });

  it('takes one that has moved to our own storage from there', async () => {
    const [source] = await sourcesFor([UPLOAD], { hasMoved: true });

    expect(source!.inStorage).toBe(KEPT);
    expect(await (await source!.load()).text()).toBe('kept');
    expect(fetchRemoteDocument).not.toHaveBeenCalled();
  });

  it("fails the position of another business's upload without fetching it", async () => {
    const [own, foreign] = await sourcesFor([UPLOAD, UPLOAD.replace(BUSINESS, OTHER_BUSINESS)]);

    expect(own!.inStorage?.storageKey).toBe(UPLOAD);
    expect(foreign!.inStorage).toBeUndefined();
    await expect(foreign!.load()).rejects.toThrow('uploaded for another business');
    expect(fetchRemoteDocument).not.toHaveBeenCalled();
  });

  it('attaches the file of another document by the address that is shown for it', async () => {
    const [shown, notSeen] = await sourcesFor([SHOWN, SHOWN.replace(/1$/, '2')]);

    expect(shown!.inStorage).toBe(KEPT);
    expect(await (await shown!.load()).text()).toBe('kept');

    expect(notSeen!.inStorage).toBeUndefined();
    await expect(notSeen!.load()).rejects.toThrow(
      'There is no such file in Accounter, or you may not open it',
    );
    expect(fetchRemoteDocument).not.toHaveBeenCalled();
  });

  it('fetches and stores any other URL as before', async () => {
    const [source] = await sourcesFor(['https://example.com/invoice.pdf']);

    expect(source!.inStorage).toBeUndefined();
    await source!.load();
    expect(fetchRemoteDocument).toHaveBeenCalledWith('https://example.com/invoice.pdf');
  });
});

describe('the address of a file in Accounter as the link of a document', () => {
  it.each([
    { file: UPLOAD },
    { image: UPLOAD.replace('.pdf', '.jpg') },
    { file: UPLOAD.replace(BUSINESS, OTHER_BUSINESS) },
    { file: SHOWN },
  ])('is refused, since the document would have no file of its own: %j', async addresses => {
    const record = { documentType: 'INVOICE', ...addresses };
    expect(await callMutation('insertDocument', { record }, injectorWith())).toEqual({
      __typename: 'CommonError',
      message: expect.stringContaining('attach its address with batchUploadDocumentsFromUrls'),
    });
  });
});
