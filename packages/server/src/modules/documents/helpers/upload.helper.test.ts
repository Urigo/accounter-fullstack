import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { DocumentType } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { AnthropicProvider } from '../../app-providers/anthropic.js';
import { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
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
  function injectorWithStorage() {
    const uploadInvoiceToCloudinary = vi.fn().mockResolvedValue({
      fileUrl: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.pdf',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/fresh.jpg',
      publicId: 'owner/fresh',
      resourceType: 'image',
    });
    const discardUploads = vi.fn().mockResolvedValue(undefined);
    const injector = {
      get: (token: unknown) => {
        if (token === CloudinaryProvider) return { uploadInvoiceToCloudinary, discardUploads };
        if (token === AdminContextProvider) {
          return {
            getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }),
            adminContextByOwnerIdLoader: { load: vi.fn().mockResolvedValue(null) },
          };
        }
        if (token === BusinessesProvider) {
          return {
            getBusinessByIdLoader: {
              load: vi.fn().mockRejectedValue(new Error('business lookup failed')),
            },
          };
        }
        if (token === AnthropicProvider) {
          return {
            releaseIdleConnection: vi.fn().mockResolvedValue(undefined),
            extractInvoiceDetails: vi.fn().mockRejectedValue(new Error('OCR model unavailable')),
          };
        }
        return { releaseIdleConnection: vi.fn().mockResolvedValue(undefined) };
      },
    } as unknown as Injector;
    return { injector, uploadInvoiceToCloudinary, discardUploads };
  }
  const FRESH_UPLOAD = { publicId: 'owner/fresh', resourceType: 'image' };
  const pdf = () => new Blob(['%PDF-1.7'], { type: 'application/pdf' });

  it('stores the file in file storage', async () => {
    const { injector, uploadInvoiceToCloudinary } = injectorWithStorage();

    const { document, upload } = await getDocumentFromFile(injector, pdf(), null, true);

    expect(uploadInvoiceToCloudinary).toHaveBeenCalledTimes(1);
    expect(document.file).toBe('https://res.cloudinary.com/demo/image/upload/v1/fresh.pdf');
    // the caller deletes this upload when storing the document fails
    expect(upload).toEqual({ publicId: 'owner/fresh', resourceType: 'image' });
  });

  it('records a file already in storage under its own URL, without storing it again', async () => {
    const { injector, uploadInvoiceToCloudinary } = injectorWithStorage();
    const stored = 'https://res.cloudinary.com/demo/image/upload/agent-uploads/a/b.pdf';

    const { document, upload } = await getDocumentFromFile(
      injector,
      pdf(),
      null,
      true,
      undefined,
      undefined,
      stored,
    );

    expect(uploadInvoiceToCloudinary).not.toHaveBeenCalled();
    expect(document.file).toBe(stored);
    expect(document.image).toBe(
      'https://res.cloudinary.com/demo/image/upload/agent-uploads/a/b.jpg',
    );
    // the stored file is the caller's: nothing here may delete it
    expect(upload).toBeNull();
  });

  it('deletes the stored file when reading the document fails', async () => {
    const { injector, discardUploads } = injectorWithStorage();

    // not sensitive, so the OCR model reads it, and fails
    await expect(getDocumentFromFile(injector, pdf(), null, false)).rejects.toThrow(
      'Error extracting document data from file',
    );

    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(FRESH_UPLOAD)]);
  });

  it('deletes the stored file when hashing the file fails', async () => {
    const { injector, discardUploads } = injectorWithStorage();
    vi.spyOn(Blob.prototype, 'text').mockRejectedValueOnce(new Error('unreadable file'));

    await expect(getDocumentFromFile(injector, pdf(), null, true)).rejects.toThrow(
      'Error extracting document data from file',
    );

    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(FRESH_UPLOAD)]);
  });

  it('deletes the stored file when building the document fails', async () => {
    const { injector, discardUploads } = injectorWithStorage();

    // a counterparty without a VAT amount is looked up, and the lookup fails
    await expect(
      getDocumentFromFile(injector, pdf(), null, true, 'counterparty-1'),
    ).rejects.toThrow('Error extracting document data from file');

    expect(discardUploads).toHaveBeenCalledWith([expect.objectContaining(FRESH_UPLOAD)]);
  });

  it('never deletes a file that was already in storage when building the document fails', async () => {
    const { injector, discardUploads } = injectorWithStorage();

    await expect(
      getDocumentFromFile(
        injector,
        pdf(),
        null,
        true,
        'counterparty-1',
        undefined,
        'https://res.cloudinary.com/demo/image/upload/agent-uploads/a/b.pdf',
      ),
    ).rejects.toThrow('Error extracting document data from file');

    // nothing of its own was uploaded, so nothing is passed on to be deleted
    expect(discardUploads.mock.calls.flat(2).filter(Boolean)).toEqual([]);
  });
});
