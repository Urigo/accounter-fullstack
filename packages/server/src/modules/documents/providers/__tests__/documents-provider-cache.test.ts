import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { DocumentsProvider } from '../documents.provider.js';

type DocumentRow = {
  id: string;
  charge_id: string;
  creditor_id?: string | null;
  debtor_id?: string | null;
  file_hash?: string | null;
};

function makeProvider(options: {
  documents: DocumentRow[];
  applyWrite?: (text: string, params: unknown[], documents: DocumentRow[]) => void;
  returnRows?: (text: string, params: unknown[]) => unknown[];
}) {
  const documents = options.documents.map(document => ({ ...document }));
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)) {
      await writeGate();
      options.applyWrite?.(text, params, documents);
      const rows = options.returnRows?.(text, params) ?? [];
      return { rows, rowCount: rows.length };
    }
    if (text.includes('accounter_schema.documents') || text.includes('get_documents')) {
      // Allocation status and document lookups both receive the current rows; the loaders pick
      // the fields they need.
      return {
        rows: documents.map(document => ({
          ...document,
          document_id: document.id,
          status: null,
        })),
        rowCount: documents.length,
      };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;

  return {
    provider: new DocumentsProvider(db, adminContextProvider),
    query,
    releaseWrite: () => releaseWrite?.(),
  };
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe('DocumentsProvider cache invalidation', () => {
  it('clears both the old and new charge after updateDocument moves a document', async () => {
    const updated: DocumentRow = {
      id: 'doc-1',
      charge_id: 'charge-new',
      creditor_id: 'cred-new',
    };
    const { provider, query, releaseWrite } = makeProvider({
      documents: [{ id: 'doc-1', charge_id: 'charge-old', creditor_id: 'cred-old' }],
      applyWrite: (_text, _params, documents) => {
        documents[0] = { ...updated };
      },
      returnRows: () => [updated],
    });
    const loader = provider.getDocumentsByChargeIdLoader;
    await expect(loader.load('charge-new')).resolves.toEqual([]);

    const pending = provider.updateDocument({
      documentId: 'doc-1',
      chargeId: 'charge-new',
      creditorId: 'cred-new',
    } as never);
    await waitForWrite(query);
    await expect(loader.load('charge-new')).resolves.toEqual([]);

    releaseWrite();
    await pending;

    await expect(loader.load('charge-new')).resolves.toEqual([
      expect.objectContaining({ id: 'doc-1', charge_id: 'charge-new' }),
    ]);
  });

  it('does not serve a deleted document from the charge loader', async () => {
    const existing: DocumentRow = { id: 'doc-1', charge_id: 'charge-1', creditor_id: 'cred-1' };
    const { provider, query, releaseWrite } = makeProvider({
      documents: [existing],
      applyWrite: (_text, _params, documents) => {
        documents.splice(0, documents.length);
      },
      returnRows: () => [{ id: 'doc-1' }],
    });
    const loader = provider.getDocumentsByChargeIdLoader;
    await expect(loader.load('charge-1')).resolves.toEqual([
      expect.objectContaining({ id: 'doc-1' }),
    ]);

    const pending = provider.deleteDocument({ documentId: 'doc-1' } as never);
    await waitForWrite(query);
    await loader.load('charge-1');

    releaseWrite();
    await pending;

    await expect(loader.load('charge-1')).resolves.toEqual([]);
  });

  it('insertDocuments invalidates affected charge and business loaders after the write', async () => {
    const { provider, query, releaseWrite } = makeProvider({ documents: [] });
    const chargeClear = vi.spyOn(provider.getDocumentsByChargeIdLoader, 'clear');
    const businessClear = vi.spyOn(provider.getDocumentsByBusinessIdLoader, 'clear');

    const pending = provider.insertDocuments({
      documents: [
        { chargeId: 'charge-1', creditorId: 'cred-1', debtorId: 'debt-1', ownerId: 'owner-1' },
      ],
    } as never);
    await waitForWrite(query);
    expect(chargeClear).not.toHaveBeenCalled();
    expect(businessClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(chargeClear).toHaveBeenCalledWith('charge-1');
    expect(businessClear).toHaveBeenCalledWith('cred-1');
    expect(businessClear).toHaveBeenCalledWith('debt-1');
  });

  it('replaceDocumentsChargeId invalidates both charges after the write', async () => {
    const { provider, query, releaseWrite } = makeProvider({ documents: [] });
    const invalidateSpy = vi.spyOn(provider, 'invalidateByChargeId');
    const chargeClear = vi.spyOn(provider.getDocumentsByChargeIdLoader, 'clear');

    const pending = provider.replaceDocumentsChargeId({
      assertChargeID: 'charge-new',
      replaceChargeID: 'charge-old',
    } as never);
    await waitForWrite(query);
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(chargeClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(invalidateSpy).toHaveBeenCalledWith('charge-new');
    expect(chargeClear).toHaveBeenCalledWith('charge-old');
  });
});
