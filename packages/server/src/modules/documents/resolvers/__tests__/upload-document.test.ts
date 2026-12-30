import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { degradeChargesAccountantApproval } from '../../../accountant-approval/helpers/degrade-charges.helper.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { transactionOutcomeUnknown } from '../../../app-providers/commit-outcome.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { getDocumentFromFile } from '../../helpers/upload.helper.js';
import { DocumentsProvider } from '../../providers/documents.provider.js';
import { documentsResolvers } from '../documents.resolver.js';

/**
 * `uploadDocument` stores the file before it opens the transaction (Cloudinary cannot join it), then
 * inserts the document and sends its charge back for review in one transaction. When that
 * transaction fails, the file is deleted with the rows it would have belonged to.
 */

// See reprocess-document-ocr.test.ts: the Green Invoice client needs a build step.
vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

vi.mock('../../helpers/upload.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getDocumentFromFile: vi.fn(),
}));

vi.mock('../../../accountant-approval/helpers/degrade-charges.helper.js', () => ({
  degradeChargesAccountantApproval: vi.fn(),
}));

const CHARGE_ID = 'cc000000-0000-4000-8000-000000000001';
const UPLOAD = { publicId: 'owner/fresh', resourceType: 'image' as const };
const TX_CLIENT = { name: 'transaction-client' };

function setup({
  inserted = [{ id: 'document-1', charge_id: CHARGE_ID }],
  commitError,
}: { inserted?: unknown[]; commitError?: Error } = {}) {
  const steps: string[] = [];
  const insertDocuments = vi.fn(async () => {
    steps.push('insert document');
    return inserted;
  });
  const transaction = vi.fn(async (scope: (client: unknown) => Promise<unknown>) => {
    steps.push('begin');
    const result = await scope(TX_CLIENT);
    if (commitError) {
      throw commitError;
    }
    steps.push('commit');
    return result;
  });
  const discardUploads = vi.fn(async () => {
    steps.push('delete upload');
  });
  vi.mocked(degradeChargesAccountantApproval).mockImplementation(async () => {
    steps.push('degrade');
    return new Map();
  });
  const providers = new Map<unknown, unknown>([
    [CloudinaryProvider, { discardUploads }],
    [TenantAwareDBClient, { transaction }],
    [DocumentsProvider, { insertDocuments }],
  ]);
  const injector = {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`unexpected provider ${String(token)}`);
      }
      return providers.get(token);
    },
  } as unknown as Injector;
  return { injector, steps, insertDocuments, discardUploads };
}

function uploadDocument(injector: Injector) {
  const resolver = documentsResolvers.Mutation!.uploadDocument as (
    parent: unknown,
    args: unknown,
    context: unknown,
    info: unknown,
  ) => Promise<unknown>;
  return resolver({}, { file: new Blob(['%PDF-']), chargeId: CHARGE_ID }, { injector }, {});
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(getDocumentFromFile).mockResolvedValue({
    document: { chargeId: CHARGE_ID } as never,
    upload: UPLOAD,
  });
});

describe('Mutation.uploadDocument', () => {
  it('inserts the document and sends its charge back for review in one transaction', async () => {
    const { injector, steps, insertDocuments, discardUploads } = setup();

    await expect(uploadDocument(injector)).resolves.toEqual({
      document: { id: 'document-1', charge_id: CHARGE_ID },
    });

    expect(steps).toEqual(['begin', 'insert document', 'degrade', 'commit']);
    expect(insertDocuments).toHaveBeenCalledWith(expect.anything(), TX_CLIENT);
    expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [CHARGE_ID, CHARGE_ID]);
    expect(discardUploads).not.toHaveBeenCalled();
  });

  it('deletes the uploaded file when the document is not inserted', async () => {
    const { injector, steps, discardUploads } = setup({ inserted: [] });

    await expect(uploadDocument(injector)).resolves.toMatchObject({
      __typename: 'CommonError',
      message: 'Error uploading document',
    });

    expect(steps).toEqual(['begin', 'insert document', 'delete upload']);
    expect(discardUploads).toHaveBeenCalledWith([UPLOAD]);
  });

  it('deletes the uploaded file when the charge cannot be sent back for review', async () => {
    const { injector, steps, discardUploads } = setup();
    vi.mocked(degradeChargesAccountantApproval).mockRejectedValueOnce(new Error('not allowed'));

    await expect(uploadDocument(injector)).resolves.toMatchObject({ __typename: 'CommonError' });

    expect(steps).not.toContain('commit');
    expect(discardUploads).toHaveBeenCalledWith([UPLOAD]);
  });

  it('keeps the uploaded file when the commit may have saved the document', async () => {
    const { injector, discardUploads } = setup({
      commitError: transactionOutcomeUnknown(new Error('Connection terminated unexpectedly')),
    });

    await expect(uploadDocument(injector)).resolves.toMatchObject({ __typename: 'CommonError' });

    expect(discardUploads).not.toHaveBeenCalled();
  });

  it('stores nothing when reading the file fails', async () => {
    const { injector, steps } = setup();
    vi.mocked(getDocumentFromFile).mockRejectedValueOnce(
      new Error('Error extracting document data from file'),
    );

    await expect(uploadDocument(injector)).resolves.toMatchObject({ __typename: 'CommonError' });

    // getDocumentFromFile deletes its own upload when it fails
    expect(steps).toEqual([]);
  });
});
