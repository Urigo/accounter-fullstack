import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { _DOLLAR_defs_Document } from '@accounter/green-invoice-graphql';
import { AccountantApprovalProvider } from '../../../accountant-approval/providers/accountant-approval.provider.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { GreenInvoiceClientProvider } from '../../../app-providers/green-invoice-client.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { IssuedDocumentsProvider } from '../../../documents/providers/issued-documents.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { insertNewDocumentFromGreenInvoice } from '../green-invoice.helper.js';

const UPLOAD = { publicId: 'owner-1/doc', resourceType: 'image' as const };
const TX_CLIENT = { name: 'transaction-client' };

const greenInvoiceDocument = {
  id: 'gi-doc-1',
  type: 305,
  amount: 1170,
  vat: 170,
  number: '1001',
  currency: 'ILS',
  documentDate: '2026-12-01',
  status: 0,
  client: { id: 'gi-client-1' },
  income: [{ description: 'Consulting' }],
} as unknown as _DOLLAR_defs_Document;

function setup({
  linkedDocuments,
  insertIssuedDocumentsError,
  existingCharge,
  degradeError,
}: {
  linkedDocuments?: Array<{ id: string }>;
  insertIssuedDocumentsError?: Error;
  existingCharge?: { id: string; owner_id: string };
  degradeError?: Error;
} = {}) {
  const steps: string[] = [];
  const uploadInvoiceToCloudinary = vi.fn(async () => {
    steps.push('upload');
    return { fileUrl: 'https://cdn/doc.pdf', imageUrl: 'https://cdn/doc.jpg', ...UPLOAD };
  });
  const discardUploads = vi.fn(async () => {
    steps.push('delete upload');
  });
  const transaction = vi.fn(async (scope: (client: unknown) => Promise<unknown>) => {
    steps.push('begin');
    const result = await scope(TX_CLIENT);
    steps.push('commit');
    return result;
  });
  const generateCharge = vi.fn(async () => {
    steps.push('generate charge');
    return { id: 'charge-new', owner_id: 'owner-1' };
  });
  const insertDocuments = vi.fn(async () => {
    steps.push('insert document');
    return [{ id: 'doc-new', owner_id: 'owner-1', charge_id: 'charge-new' }];
  });
  const insertIssuedDocuments = vi.fn(async () => {
    steps.push('insert issued document');
    if (insertIssuedDocumentsError) {
      throw insertIssuedDocumentsError;
    }
    return [];
  });

  const degradeChargeAccountantApproval = vi.fn(async (chargeId: string) => {
    steps.push(`degrade ${chargeId}`);
    if (degradeError) {
      throw degradeError;
    }
    return null;
  });

  const providers = new Map<unknown, unknown>([
    [AccountantApprovalProvider, { degradeChargeAccountantApproval }],
    [
      GreenInvoiceClientProvider,
      {
        getDocumentLinks: vi.fn().mockResolvedValue({ en: 'https://files/doc.pdf' }),
        documentLoader: {
          load: vi.fn().mockResolvedValue(linkedDocuments ? { linkedDocuments } : null),
        },
      },
    ],
    [CloudinaryProvider, { uploadInvoiceToCloudinary, discardUploads }],
    [TenantAwareDBClient, { transaction }],
    [
      ChargesProvider,
      { generateCharge, getChargeByIdLoader: { load: vi.fn().mockResolvedValue(existingCharge) } },
    ],
    [DocumentsProvider, { insertDocuments, getDocumentsByIdLoader: { load: vi.fn() } }],
    [
      IssuedDocumentsProvider,
      {
        insertIssuedDocuments,
        // no linked document has a local record
        getIssuedDocumentsByExternalIdLoader: { load: vi.fn().mockResolvedValue(undefined) },
      },
    ],
    [
      ClientsProvider,
      { getClientByGreenInvoiceIdLoader: { load: vi.fn().mockResolvedValue(null) } },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;

  return {
    injector,
    steps,
    discardUploads,
    generateCharge,
    insertDocuments,
    insertIssuedDocuments,
    degradeChargeAccountantApproval,
  };
}

describe('insertNewDocumentFromGreenInvoice — one transaction, and the upload cleaned up', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('file content'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('uploads first, then writes the charge, document and issued document in one transaction', async () => {
    const { injector, steps, discardUploads, generateCharge, insertDocuments, insertIssuedDocuments } =
      setup();

    const document = await insertNewDocumentFromGreenInvoice(
      injector,
      greenInvoiceDocument,
      'owner-1',
    );

    expect(document).toMatchObject({ id: 'doc-new' });
    expect(steps).toEqual([
      'upload',
      'begin',
      'generate charge',
      'insert document',
      'insert issued document',
      'degrade charge-new',
      'commit',
    ]);
    expect(generateCharge).toHaveBeenCalledWith(expect.anything(), TX_CLIENT);
    expect(insertDocuments).toHaveBeenCalledWith(expect.anything(), TX_CLIENT);
    expect(insertIssuedDocuments).toHaveBeenCalledWith(expect.anything(), TX_CLIENT);
    expect(discardUploads).not.toHaveBeenCalled();
  });

  it('runs the caller writes inside the same transaction', async () => {
    const { injector, steps } = setup();
    const afterInsert = vi.fn(async () => {
      steps.push('caller write');
    });

    await insertNewDocumentFromGreenInvoice(
      injector,
      greenInvoiceDocument,
      'owner-1',
      null,
      afterInsert,
    );

    expect(afterInsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'doc-new' }), TX_CLIENT);
    expect(steps.slice(-3)).toEqual(['caller write', 'degrade charge-new', 'commit']);
  });

  it("sends an approved charge back for review in the document's transaction", async () => {
    const { injector, steps, generateCharge } = setup({
      existingCharge: { id: 'charge-approved', owner_id: 'owner-1' },
    });

    await insertNewDocumentFromGreenInvoice(
      injector,
      greenInvoiceDocument,
      'owner-1',
      'charge-approved',
    );

    expect(generateCharge).not.toHaveBeenCalled();
    expect(steps.slice(steps.indexOf('begin'))).toEqual([
      'begin',
      'insert document',
      'insert issued document',
      'degrade charge-approved',
      'commit',
    ]);
  });

  it('rolls back and deletes the uploaded file when the charge cannot be sent back for review', async () => {
    const { injector, steps, discardUploads } = setup({
      existingCharge: { id: 'charge-approved', owner_id: 'owner-1' },
      degradeError: new Error('not allowed to change the charge'),
    });

    await expect(
      insertNewDocumentFromGreenInvoice(injector, greenInvoiceDocument, 'owner-1', 'charge-approved'),
    ).rejects.toThrow('not allowed to change the charge');

    expect(steps).not.toContain('commit');
    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(UPLOAD)]);
  });

  it('rolls back and deletes the uploaded file when a write fails', async () => {
    const { injector, steps, discardUploads } = setup({
      insertIssuedDocumentsError: new Error('duplicate key'),
    });

    await expect(
      insertNewDocumentFromGreenInvoice(injector, greenInvoiceDocument, 'owner-1'),
    ).rejects.toThrow('Error adding Green Invoice document gi-doc-1');

    expect(steps).not.toContain('commit');
    expect(steps.at(-1)).toBe('delete upload');
    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(UPLOAD)]);
  });

  it('deletes the uploaded file when the caller writes fail', async () => {
    const { injector, steps, discardUploads } = setup();

    await expect(
      insertNewDocumentFromGreenInvoice(injector, greenInvoiceDocument, 'owner-1', null, () =>
        Promise.reject(new Error('closing a linked document failed')),
      ),
    ).rejects.toThrow('closing a linked document failed');

    expect(steps).not.toContain('commit');
    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(UPLOAD)]);
  });

  it('deletes the uploaded file when a lookup alongside the upload fails, before any write', async () => {
    // a linked document with no local record fails the lookup
    const { injector, steps, discardUploads } = setup({ linkedDocuments: [{ id: 'gi-linked' }] });

    await expect(
      insertNewDocumentFromGreenInvoice(injector, greenInvoiceDocument, 'owner-1'),
    ).rejects.toThrow('gi-linked');

    expect(steps).toEqual(['upload', 'delete upload']);
    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(UPLOAD)]);
  });
});
