import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LedgerLockError } from '../../../../shared/errors.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { DocumentsProvider } from '../documents.provider.js';

const OWNER_ID = '00000000-0000-0000-0000-0000000000b1';
const DOCUMENT_ID = '00000000-0000-4000-8000-0000000000d1';

type StoredDocument = {
  id: string;
  owner_id: string;
  date: string | null;
  vat_report_date_override: string | null;
  charge_id: string | null;
  serial_number: string | null;
  file_hash: string | null;
  debtor_id: string | null;
  creditor_id: string | null;
};

function makeProvider({
  document,
  ledgerLock,
}: {
  document: StoredDocument;
  ledgerLock: string | undefined;
}) {
  const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: OWNER_ID, ledgerLock })),
    adminContextByOwnerIdLoader: {
      load: vi.fn(async (ownerId: string) => ({ ownerId, ledgerLock })),
    },
  } as unknown as AdminContextProvider;
  const provider = new DocumentsProvider(
    { query } as unknown as TenantAwareDBClient,
    adminContextProvider,
  );
  provider.getDocumentsByIdLoader = {
    load: vi.fn(async () => document),
    clear: vi.fn(),
    prime: vi.fn(),
  } as unknown as DocumentsProvider['getDocumentsByIdLoader'];
  return { provider, query };
}

const document = (overrides: Partial<StoredDocument> = {}): StoredDocument => ({
  id: DOCUMENT_ID,
  owner_id: OWNER_ID,
  date: '2025-12-15',
  vat_report_date_override: null,
  charge_id: null,
  serial_number: 'INV-1',
  file_hash: null,
  debtor_id: null,
  creditor_id: null,
  ...overrides,
});

const writes = (query: ReturnType<typeof vi.fn>) =>
  query.mock.calls.filter(([text]) => /\b(UPDATE|DELETE)\b/i.test(String(text)));

describe('DocumentsProvider — ledger lock on source data', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses updating a document dated in the locked period', async () => {
    const { provider, query } = makeProvider({
      document: document(),
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.updateDocument({ documentId: DOCUMENT_ID, description: 'edited' }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(writes(query)).toHaveLength(0);
  });

  it('refuses moving an open document into the locked period', async () => {
    const { provider, query } = makeProvider({
      document: document({ date: '2026-01-15' }),
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.updateDocument({
        documentId: DOCUMENT_ID,
        date: '2025-12-20' as never,
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(writes(query)).toHaveLength(0);
  });

  it('refuses updating a locked document through a VAT report date override', async () => {
    const { provider, query } = makeProvider({
      document: document({ date: '2026-01-15', vat_report_date_override: '2025-12-31' }),
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.updateDocument({ documentId: DOCUMENT_ID, description: 'edited' }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(writes(query)).toHaveLength(0);
  });

  it('refuses deleting a document dated in the locked period', async () => {
    const { provider, query } = makeProvider({
      document: document(),
      ledgerLock: '2025-12-31',
    });

    await expect(provider.deleteDocument({ documentId: DOCUMENT_ID })).rejects.toBeInstanceOf(
      LedgerLockError,
    );
    expect(writes(query)).toHaveLength(0);
  });

  it('refuses OCR filling a document dated in the locked period', async () => {
    const { provider, query } = makeProvider({
      document: document(),
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.fillDocumentFromOcr({ documentId: DOCUMENT_ID, description: 'OCR' }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(writes(query)).toHaveLength(0);
  });

  it('allows editing and deleting a document in the open period', async () => {
    const { provider, query } = makeProvider({
      document: document({ date: '2026-01-15' }),
      ledgerLock: '2025-12-31',
    });

    await provider.updateDocument({ documentId: DOCUMENT_ID, description: 'edited' });
    await provider.deleteDocument({ documentId: DOCUMENT_ID });
    await provider.fillDocumentFromOcr({ documentId: DOCUMENT_ID, description: 'OCR' });

    expect(writes(query)).toHaveLength(3);
  });

  it('allows the change again once the ledger is reopened', async () => {
    const { provider, query } = makeProvider({
      document: document(),
      ledgerLock: '2025-11-30',
    });

    await provider.updateDocument({ documentId: DOCUMENT_ID, description: 'edited' });
    expect(writes(query)).toHaveLength(1);
  });
});
