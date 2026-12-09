import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { emailIngestionModule } from '../index.js';
import { gmailListenerModule } from '../../gmail-listener/index.js';
import { emailIngestionResolvers } from '../resolvers/email-ingestion.resolver.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import { getDocumentFromFile } from '../../documents/helpers/upload.helper.js';

vi.mock('../../documents/helpers/upload.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../documents/helpers/upload.helper.js')>()),
  getDocumentFromFile: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Mock DI helpers
// ---------------------------------------------------------------------------

type MockProviders = {
  businessesProvider?: Partial<BusinessesProvider>;
  adminContextProvider?: Partial<AdminContextProvider>;
  documentsProvider?: Partial<DocumentsProvider>;
  chargesProvider?: Partial<ChargesProvider>;
  dbClient?: Partial<TenantAwareDBClient>;
  cloudinaryProvider?: Partial<CloudinaryProvider>;
};

function createMockInjector(providers: MockProviders = {}): Injector {
  const businessesProvider = {
    getBusinessByEmail: vi.fn().mockResolvedValue(null),
    ...providers.businessesProvider,
  };
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn().mockResolvedValue({ ownerId: 'owner-1' }),
    ...providers.adminContextProvider,
  };
  const documentsProvider = {
    getDocumentByHash: { load: vi.fn().mockResolvedValue(null) },
    insertDocuments: vi.fn().mockResolvedValue([]),
    ...providers.documentsProvider,
  };
  const chargesProvider = {
    generateCharge: vi.fn().mockResolvedValue({ id: 'charge-1' }),
    ...providers.chargesProvider,
  };
  const dbClient = {
    transaction: vi.fn().mockImplementation(async (fn: (client: unknown) => Promise<unknown>) =>
      fn({}),
    ),
    ...providers.dbClient,
  };
  const cloudinaryProvider = {
    discardUploads: vi.fn().mockResolvedValue(undefined),
    ...providers.cloudinaryProvider,
  };

  return {
    get: <T>(token: unknown): T => {
      if (token === BusinessesProvider) return businessesProvider as unknown as T;
      if (token === AdminContextProvider) return adminContextProvider as unknown as T;
      if (token === DocumentsProvider) return documentsProvider as unknown as T;
      if (token === ChargesProvider) return chargesProvider as unknown as T;
      if (token === TenantAwareDBClient) return dbClient as unknown as T;
      if (token === CloudinaryProvider) return cloudinaryProvider as unknown as T;
      throw new Error(`Unexpected provider: ${String(token)}`);
    },
  } as unknown as Injector;
}

// ---------------------------------------------------------------------------
// Module structure and S02 naming guards
// ---------------------------------------------------------------------------

describe('emailIngestionModule', () => {
  it('has the correct module id', () => {
    expect(emailIngestionModule.id).toBe('email-ingestion');
  });

  it('exports CommonTypes namespace', async () => {
    const { CommonTypes } = await import('../index.js');
    expect(CommonTypes).toBeDefined();
  });

  // S02 guard: emailIngestionModule must be exported directly from
  // email-ingestion, not only via the gmail-listener shim.
  // This test fails if the export is removed or renamed back.
  it('is directly exported from email-ingestion (not only via gmail-listener shim)', () => {
    expect(emailIngestionModule).toBeDefined();
    expect(emailIngestionModule.id).toBe('email-ingestion');
  });
});

// S02 guard: resolver identifiers use email-ingestion naming.
// These tests fail if the canonical exports are removed or reverted to old names.
describe('emailIngestionResolvers (S02 naming guard)', () => {
  it('is exported from the email-ingestion resolver module', () => {
    expect(emailIngestionResolvers).toBeDefined();
  });

  it('provides Query.businessEmailConfig resolver', () => {
    expect(emailIngestionResolvers.Query?.businessEmailConfig).toBeDefined();
  });

  it('provides Mutation.insertEmailDocuments resolver', () => {
    expect(emailIngestionResolvers.Mutation?.insertEmailDocuments).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Backward-compat shim (explicit adapter — not new code)
// ---------------------------------------------------------------------------

describe('gmailListenerModule (backward-compat shim)', () => {
  it('is the same module instance as emailIngestionModule', () => {
    expect(gmailListenerModule).toBe(emailIngestionModule);
  });
});

// ---------------------------------------------------------------------------
// businessEmailConfig resolver
// ---------------------------------------------------------------------------

describe('businessEmailConfig resolver', () => {
  const resolver = emailIngestionResolvers.Query!.businessEmailConfig!;

  it('returns null when no business matches the email', async () => {
    const injector = createMockInjector({
      businessesProvider: { getBusinessByEmail: vi.fn().mockResolvedValue(null) },
    });
    const result = await resolver({} as never, { email: 'unknown@example.com' }, { injector } as never, {} as never);
    expect(result).toBeNull();
  });

  it('returns businessId and empty config when business has no suggestion_data', async () => {
    const injector = createMockInjector({
      businessesProvider: {
        getBusinessByEmail: vi.fn().mockResolvedValue({
          id: 'biz-1',
          name: 'Test Business',
          suggestion_data: null,
        }),
      },
    });
    const result = await resolver({} as never, { email: 'test@example.com' }, { injector } as never, {} as never);
    expect(result).toMatchObject({ businessId: 'biz-1' });
    expect(result?.internalEmailLinks).toBeUndefined();
    expect(result?.emailBody).toBeUndefined();
  });

  it('returns emailListener config from valid suggestion_data', async () => {
    const suggestionData = {
      emailListener: {
        internalEmailLinks: ['partner@example.com'],
        emailBody: true,
        attachments: [],
      },
    };
    const injector = createMockInjector({
      businessesProvider: {
        getBusinessByEmail: vi.fn().mockResolvedValue({
          id: 'biz-2',
          name: 'Test Business',
          suggestion_data: suggestionData,
        }),
      },
    });
    const result = await resolver({} as never, { email: 'test@example.com' }, { injector } as never, {} as never);
    expect(result).toMatchObject({
      businessId: 'biz-2',
      internalEmailLinks: ['partner@example.com'],
      emailBody: true,
      attachments: [],
    });
  });
});

// ---------------------------------------------------------------------------
// insertEmailDocuments resolver
// ---------------------------------------------------------------------------

describe('insertEmailDocuments resolver', () => {
  const resolver = emailIngestionResolvers.Mutation!.insertEmailDocuments!;

  it('returns true immediately when documents array is empty', async () => {
    const injector = createMockInjector();
    const result = await resolver(
      {} as never,
      { documents: [], userDescription: 'test', messageId: null, businessId: null },
      { injector } as never,
      {} as never,
    );
    expect(result).toBe(true);
  });

  it('skips a document that already exists in the database (dedup by hash)', async () => {
    const existingDoc = { id: 'doc-existing' };
    const mockDoc = {
      text: vi.fn().mockResolvedValue('document-content'),
      name: 'invoice.pdf',
    } as unknown as File;

    const insertDocuments = vi.fn().mockResolvedValue([]);
    const injector = createMockInjector({
      documentsProvider: {
        getDocumentByHash: { load: vi.fn().mockResolvedValue(existingDoc) } as unknown as DocumentsProvider['getDocumentByHash'],
        insertDocuments,
      },
    });

    const result = await resolver(
      {} as never,
      { documents: [mockDoc], userDescription: 'test', messageId: 'msg-1', businessId: null },
      { injector } as never,
      {} as never,
    );

    expect(result).toBe(true);
    expect(insertDocuments).not.toHaveBeenCalled();
  });

  /** A document whose text is `content`; `getDocumentFromFile` fails for one starting with `bad` */
  function emailDocument(content: string): File {
    return { text: vi.fn().mockResolvedValue(content), name: `${content}.pdf` } as unknown as File;
  }

  function mockGetDocumentFromFile() {
    vi.mocked(getDocumentFromFile).mockReset();
    vi.mocked(getDocumentFromFile).mockImplementation(async (_injector, file) => {
      const content = await (file as File).text();
      if (content.startsWith('bad')) {
        throw new Error('Error extracting document data from file');
      }
      return {
        document: { serialNumber: content } as never,
        upload: { publicId: `upload-${content}`, resourceType: 'image' },
      };
    });
  }

  it("deletes the other documents' files, and stores none, when one document fails", async () => {
    mockGetDocumentFromFile();
    const discardUploads = vi.fn().mockResolvedValue(undefined);
    const insertDocuments = vi.fn().mockResolvedValue([]);
    const injector = createMockInjector({
      documentsProvider: { insertDocuments },
      cloudinaryProvider: { discardUploads },
    });

    await expect(
      resolver(
        {} as never,
        {
          documents: [emailDocument('good'), emailDocument('bad')],
          userDescription: 'test',
          messageId: 'msg-1',
          businessId: null,
        },
        { injector } as never,
        {} as never,
      ),
    ).rejects.toThrow('Failed to insert email documents');

    expect(insertDocuments).not.toHaveBeenCalled();
    expect(discardUploads).toHaveBeenCalledWith([
      { publicId: 'upload-good', resourceType: 'image' },
    ]);
  });

  it('deletes the uploaded files when the transaction fails', async () => {
    mockGetDocumentFromFile();
    const discardUploads = vi.fn().mockResolvedValue(undefined);
    const injector = createMockInjector({
      documentsProvider: { insertDocuments: vi.fn().mockRejectedValue(new Error('insert failed')) },
      cloudinaryProvider: { discardUploads },
    });

    await expect(
      resolver(
        {} as never,
        {
          documents: [emailDocument('one'), emailDocument('two')],
          userDescription: 'test',
          messageId: 'msg-1',
          businessId: null,
        },
        { injector } as never,
        {} as never,
      ),
    ).rejects.toThrow('Failed to insert email documents');

    expect(discardUploads).toHaveBeenCalledWith(
      expect.arrayContaining([
        { publicId: 'upload-one', resourceType: 'image' },
        { publicId: 'upload-two', resourceType: 'image' },
      ]),
    );
  });

  it('keeps the files of stored documents', async () => {
    mockGetDocumentFromFile();
    const discardUploads = vi.fn().mockResolvedValue(undefined);
    const insertDocuments = vi.fn().mockResolvedValue([{ id: 'doc-1' }]);
    const injector = createMockInjector({
      documentsProvider: { insertDocuments },
      cloudinaryProvider: { discardUploads },
    });

    const result = await resolver(
      {} as never,
      {
        documents: [emailDocument('one')],
        userDescription: 'test',
        messageId: 'msg-1',
        businessId: null,
      },
      { injector } as never,
      {} as never,
    );

    expect(result).toBe(true);
    expect(insertDocuments).toHaveBeenCalledTimes(1);
    expect(discardUploads).not.toHaveBeenCalled();
  });
});
