import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownStorageOf } from '../../../files/own-storage.js';
import { DocumentType } from '../../../shared/enums.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FilesProvider } from '../providers/files.provider.js';
import {
  getDocumentFromFile,
  getOcrData,
  releaseDbConnectionForExternalWork,
  resolveOwnerSideFromUuids,
  type OcrData,
} from './upload.helper.js';

const OWNER_ID = '00000000-0000-0000-0000-000000000001';
const ISSUER_ID = '00000000-0000-0000-0000-000000000002';
const RECIPIENT_ID = '00000000-0000-0000-0000-000000000003';

function ocr(overrides: Partial<OcrData> = {}): OcrData {
  return { documentType: DocumentType.Invoice, ...overrides };
}

describe('resolveOwnerSideFromUuids', () => {
  it('makes the matched issuer the counterparty when the owner is the recipient', () => {
    const data = ocr({ suggestedIssuer: ISSUER_ID, suggestedRecipient: OWNER_ID });
    resolveOwnerSideFromUuids(data, OWNER_ID);
    expect(data).toMatchObject({ isOwnerIssuer: false, counterpartyId: ISSUER_ID });
  });

  it('makes the matched recipient the counterparty when the owner is the issuer', () => {
    const data = ocr({ suggestedIssuer: OWNER_ID, suggestedRecipient: RECIPIENT_ID });
    resolveOwnerSideFromUuids(data, OWNER_ID);
    expect(data).toMatchObject({ isOwnerIssuer: true, counterpartyId: RECIPIENT_ID });
  });

  it('infers the owner side when only one side matched', () => {
    const issuerOnly = ocr({ suggestedIssuer: ISSUER_ID });
    resolveOwnerSideFromUuids(issuerOnly, OWNER_ID);
    expect(issuerOnly).toMatchObject({ isOwnerIssuer: false, counterpartyId: ISSUER_ID });

    const recipientOnly = ocr({ suggestedRecipient: RECIPIENT_ID });
    resolveOwnerSideFromUuids(recipientOnly, OWNER_ID);
    expect(recipientOnly).toMatchObject({ isOwnerIssuer: true, counterpartyId: RECIPIENT_ID });
  });

  it('never makes the owner its own counterparty', () => {
    // A model returning the owner UUID for both sides is a contradiction. Writing it
    // into counterpartyId would collapse both document sides onto the owner in
    // figureOutSides (creditor === debtor === owner).
    const data = ocr({ suggestedIssuer: OWNER_ID, suggestedRecipient: OWNER_ID });
    resolveOwnerSideFromUuids(data, OWNER_ID);
    expect(data.counterpartyId).toBeUndefined();
  });

  it('does not flip an already-resolved counterparty when both sides matched the owner', () => {
    // The email-ingestion path pre-sets counterpartyId from the grant's sender-email
    // match. A contradictory OCR result must not invert the sides around it.
    const data = ocr({
      counterpartyId: ISSUER_ID,
      suggestedIssuer: OWNER_ID,
      suggestedRecipient: OWNER_ID,
    });
    resolveOwnerSideFromUuids(data, OWNER_ID);
    expect(data.counterpartyId).toBe(ISSUER_ID);
    expect(data.isOwnerIssuer).toBeUndefined();
  });

  it('keeps a counterparty resolved by a higher-confidence source', () => {
    const data = ocr({
      counterpartyId: RECIPIENT_ID,
      suggestedIssuer: ISSUER_ID,
      suggestedRecipient: OWNER_ID,
    });
    resolveOwnerSideFromUuids(data, OWNER_ID);
    expect(data.counterpartyId).toBe(RECIPIENT_ID);
    // …while still orienting the sides from the OCR evidence.
    expect(data.isOwnerIssuer).toBe(false);
  });

  it('uses the OCR-derived isOwnerIssuer to disambiguate two non-owner matches', () => {
    const ownerIssued = ocr({
      isOwnerIssuer: true,
      suggestedIssuer: ISSUER_ID,
      suggestedRecipient: RECIPIENT_ID,
    });
    resolveOwnerSideFromUuids(ownerIssued, OWNER_ID);
    expect(ownerIssued.counterpartyId).toBe(RECIPIENT_ID);

    const ownerReceived = ocr({
      isOwnerIssuer: false,
      suggestedIssuer: ISSUER_ID,
      suggestedRecipient: RECIPIENT_ID,
    });
    resolveOwnerSideFromUuids(ownerReceived, OWNER_ID);
    expect(ownerReceived.counterpartyId).toBe(ISSUER_ID);

    // Unknown owner side + two non-owner matches stays ambiguous — nothing assigned.
    const ambiguous = ocr({ suggestedIssuer: ISSUER_ID, suggestedRecipient: RECIPIENT_ID });
    resolveOwnerSideFromUuids(ambiguous, OWNER_ID);
    expect(ambiguous.counterpartyId).toBeUndefined();
  });

  it('is a no-op when neither side matched a business', () => {
    const data = ocr();
    resolveOwnerSideFromUuids(data, OWNER_ID);
    expect(data).toEqual({ documentType: DocumentType.Invoice });
  });
});

describe('releaseDbConnectionForExternalWork', () => {
  it('releases the pooled connection before long external work', async () => {
    const releaseIdleConnection = vi.fn().mockResolvedValue(undefined);
    const injector = { get: () => ({ releaseIdleConnection }) } as unknown as Injector;

    await releaseDbConnectionForExternalWork(injector);

    expect(releaseIdleConnection).toHaveBeenCalledTimes(1);
  });

  it('never fails the upload when the client cannot be released', async () => {
    // Best-effort by design: this is a resource optimization, and an upload that
    // has already paid for a download and an OCR pass must not die for it.
    const injector = {
      get: () => {
        throw new Error('no client in this injector');
      },
    } as unknown as Injector;

    await expect(releaseDbConnectionForExternalWork(injector)).resolves.toBeUndefined();
  });
});

describe('getOcrData', () => {
  async function ocrDateFor(date: string | null) {
    const provider = {
      releaseIdleConnection: vi.fn().mockResolvedValue(undefined),
      extractInvoiceDetails: vi.fn().mockResolvedValue({ type: DocumentType.Invoice, date }),
    };
    const injector = { get: () => provider } as unknown as Injector;
    const data = await getOcrData(injector, new Blob(['invoice']), false, { businesses: [] });
    return data.date;
  }

  it('keeps the recognized issue date as the same calendar day', async () => {
    // as a `Date` it used to be UTC midnight, stored as the previous day west of UTC
    await expect(ocrDateFor('2026-06-30')).resolves.toBe('2026-06-30');
  });

  it('drops missing and impossible dates', async () => {
    await expect(ocrDateFor(null)).resolves.toBeUndefined();
    await expect(ocrDateFor('2026-02-30')).resolves.toBeUndefined();
    await expect(ocrDateFor('2026-13-01')).resolves.toBeUndefined();
  });

  it('tells the invoice number printed on a receipt from the number of the receipt', async () => {
    const extractInvoiceDetails = vi
      .fn()
      .mockResolvedValueOnce({ referenceCode: '70001234', invoiceNumber: 'ABCD-0054' })
      .mockResolvedValueOnce({ referenceCode: '70001235', invoiceNumber: '' });
    const provider = { releaseIdleConnection: vi.fn(), extractInvoiceDetails };
    const injector = { get: () => provider } as unknown as Injector;
    const read = () => getOcrData(injector, new Blob(['r']), false, { businesses: [] });

    await expect(read()).resolves.toMatchObject({ serial: '70001234', invoiceNumber: 'ABCD-0054' });
    expect((await read()).invoiceNumber).toBeUndefined();
  });
});

describe('getDocumentFromFile', () => {
  function injectorWithStorage(fileStorage: Environment['fileStorage'] = null) {
    const uploadInvoiceToCloudinary = vi.fn().mockResolvedValue({
      fileUrl: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.pdf',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.jpg',
    });
    const add = vi.fn<FilesProvider['add']>().mockResolvedValue('file-1');
    const extractInvoiceDetails = vi.fn();
    const injector = {
      get: (token: unknown) => {
        if (token === CloudinaryProvider) return { uploadInvoiceToCloudinary };
        if (token === ENVIRONMENT) return { fileStorage };
        if (token === FilesProvider) return { add };
        if (token === AdminContextProvider) {
          return { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) };
        }
        if (token === BusinessesProvider) return { getAllBusinesses: async () => [] };
        return {
          extractInvoiceDetails,
          releaseIdleConnection: vi.fn().mockResolvedValue(undefined),
        };
      },
    } as unknown as Injector;
    return { injector, uploadInvoiceToCloudinary, add, extractInvoiceDetails };
  }
  const pdf = () => new File(['%PDF-1.7'], 'Invoice 17.pdf', { type: 'application/pdf' });

  /** What was put on the list of files. */
  async function listed(add: ReturnType<typeof injectorWithStorage>['add']) {
    expect(add).toHaveBeenCalledTimes(1);
    const { file, ...rest } = add.mock.calls[0]![0];
    const { name, type } = file as File;
    return { ...rest, name, type, content: await file!.text() };
  }

  it('stores the file in file storage, and puts it on the list of files', async () => {
    const { injector, uploadInvoiceToCloudinary, add } = injectorWithStorage();

    const document = await getDocumentFromFile(injector, pdf(), null, true);

    expect(uploadInvoiceToCloudinary).toHaveBeenCalledTimes(1);
    expect(document).toMatchObject({
      ownerId: OWNER_ID,
      fileId: 'file-1',
      file: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.pdf',
      image: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.jpg',
    });
    expect(await listed(add)).toMatchObject({
      id: null,
      ownerId: OWNER_ID,
      storage: 'CLOUDINARY',
      storageKey: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.pdf',
      name: 'Invoice 17.pdf',
      type: 'application/pdf',
      content: '%PDF-1.7',
    });
  });

  it('still lists the file when reading it fails before it is stored', async () => {
    const { injector, uploadInvoiceToCloudinary, add, extractInvoiceDetails } =
      injectorWithStorage();
    const uploaded = await uploadInvoiceToCloudinary();
    let store!: () => void;
    uploadInvoiceToCloudinary.mockReturnValue(
      new Promise(resolve => {
        store = () => resolve(uploaded);
      }),
    );
    extractInvoiceDetails.mockRejectedValue(new Error('not read'));

    const ended = vi.fn();
    const reading = getDocumentFromFile(injector, pdf(), null, false).finally(ended);
    await vi.waitFor(() => expect(extractInvoiceDetails).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(ended).not.toHaveBeenCalled();
    store();
    await expect(reading).rejects.toThrow('Error extracting document data from file');
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('puts no file on the list that the storage did not take', async () => {
    const { injector, uploadInvoiceToCloudinary, add } = injectorWithStorage();
    uploadInvoiceToCloudinary.mockRejectedValue(new Error('no storage'));

    await expect(getDocumentFromFile(injector, pdf(), null, true)).rejects.toThrow();
    expect(add).not.toHaveBeenCalled();
  });

  it('records a file already in storage under its own URL, without storing it again', async () => {
    const { injector, uploadInvoiceToCloudinary, add } = injectorWithStorage();
    const stored = 'https://res.cloudinary.com/demo/image/upload/agent-uploads/a/b.pdf';

    const document = await getDocumentFromFile(injector, pdf(), null, true, undefined, undefined, {
      storage: 'CLOUDINARY',
      storageKey: stored,
    });

    expect(uploadInvoiceToCloudinary).not.toHaveBeenCalled();
    expect(document).toMatchObject({
      fileId: 'file-1',
      file: stored,
      image: 'https://res.cloudinary.com/demo/image/upload/agent-uploads/a/b.jpg',
    });
    expect(await listed(add)).toMatchObject({
      storage: 'CLOUDINARY',
      storageKey: stored,
      name: 'Invoice 17.pdf',
    });
  });

  describe('with a storage of our own', () => {
    const folders: string[] = [];
    async function ownStorage() {
      const folder = await mkdtemp(join(tmpdir(), 'accounter-files-'));
      folders.push(folder);
      return { folder };
    }
    afterEach(async () => {
      await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true })));
    });
    const attach = (injector: Injector, ownerId: string) => {
      const kept = { id: 'file-0', storage: 'OWN' as const, storageKey: 'kept', ownerId };
      return getDocumentFromFile(injector, pdf(), null, true, undefined, undefined, kept);
    };

    it('stores the file there, and records no address', async () => {
      const fileStorage = await ownStorage();
      const { injector, uploadInvoiceToCloudinary, add } = injectorWithStorage(fileStorage);

      const document = await getDocumentFromFile(injector, pdf(), null, true);

      expect(uploadInvoiceToCloudinary).not.toHaveBeenCalled();
      expect(document).toMatchObject({ fileId: 'file-1', file: null, image: null });
      const { id, storage, storageKey } = await listed(add);
      expect([storage, storageKey]).toEqual(['OWN', `${OWNER_ID}/${id}`]);
      const stored = await ownStorageOf({ fileStorage })!.open(storageKey);
      expect(await new Response(stored!.body).text()).toBe('%PDF-1.7');
    });

    it('takes the file of another document of the same business as it is', async () => {
      const { injector, add } = injectorWithStorage(await ownStorage());
      expect(await attach(injector, OWNER_ID)).toMatchObject({ fileId: 'file-0', file: null });
      expect(add).not.toHaveBeenCalled();
    });

    it('stores the file of another business again, as its own', async () => {
      const { injector, add } = injectorWithStorage(await ownStorage());
      expect(await attach(injector, ISSUER_ID)).toMatchObject({ fileId: 'file-1', file: null });
      expect(await listed(add)).toMatchObject({ ownerId: OWNER_ID, storage: 'OWN' });
    });
  });
});
