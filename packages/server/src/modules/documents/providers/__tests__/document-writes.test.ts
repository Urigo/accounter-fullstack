import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { IInsertDocumentsParams } from '../../types.js';
import { DocumentsProvider } from '../documents.provider.js';

/** What a write to the documents forgets of what the request read before, and what it reads for it. */

const rows = [
  { id: 'd1', charge_id: 'c1', debtor_id: 'b1', creditor_id: 'b2' },
  { id: 'd2', charge_id: 'c2', debtor_id: 'b3', creditor_id: 'b4' },
];

let statements: string[];
let provider: DocumentsProvider;
let query: ReturnType<typeof vi.fn<(text: string) => Promise<{ rows: object[] }>>>;

const answer = async (text: string) => {
  const [verb] = text.trim().split(/\s/, 1);
  statements.push(verb);
  return { rows: verb === 'SELECT' ? rows : [] };
};

/** Has the request read something while its next statement runs, as a field can during a write. */
const readDuringNextStatement = (read: () => Promise<unknown>) =>
  query.mockImplementationOnce(async text => {
    await read();
    return answer(text);
  });

beforeEach(() => {
  statements = [];
  query = vi.fn(answer);
  provider = new DocumentsProvider(
    { query } as unknown as TenantAwareDBClient,
    {
      getVerifiedAdminContext: async () => ({ ownerId: 'owner' }),
    } as unknown as AdminContextProvider,
  );
});

const newDocument = {
  chargeId: 'c1',
  debtorId: 'b1',
  creditorId: 'b5',
  fileHash: '123',
  documentType: 'INVOICE',
} as IInsertDocumentsParams['documents'][number];

/** Lets a read that was started and left running reach the database. */
const settle = () => new Promise(resolve => setImmediate(resolve));

describe('DocumentsProvider writes', () => {
  it('forgets a document before it sends its update', async () => {
    await provider.getDocumentsByIdLoader.load('d1');
    const forget = vi.spyOn(provider.getDocumentsByIdLoader, 'clear');
    let forgottenBefore: unknown[][] = [];
    query.mockImplementationOnce(async () => {
      forgottenBefore = [...forget.mock.calls];
      return { rows: [] };
    });

    await provider.updateDocument({ documentId: 'd1' });

    expect(forgottenBefore).toEqual([['d1']]);
  });

  it('adds documents without reading the ones their charge has', async () => {
    await provider.insertDocuments({ documents: [newDocument] });
    await settle();

    expect(statements).toEqual(['INSERT']);
  });

  it('forgets what finds an added document, also when read as it was added', async () => {
    readDuringNextStatement(async () => {
      await provider.getDocumentsByChargeIdLoader.loadMany(['c1', 'c2']);
      await provider.getDocumentsByBusinessIdLoader.loadMany(['b1', 'b3', 'b5']);
      await provider.getDocumentByHash.load(123);
    });
    await provider.insertDocuments({ documents: [newDocument] });
    statements = [];

    await provider.getDocumentsByChargeIdLoader.load('c2');
    await provider.getDocumentsByBusinessIdLoader.load('b3');
    await provider.getDocumentsByIdLoader.load('d1');
    expect(statements).toEqual([]);

    await provider.getDocumentsByChargeIdLoader.load('c1');
    expect(statements).toEqual(['SELECT']);
    await provider.getDocumentsByBusinessIdLoader.load('b1');
    expect(statements).toEqual(['SELECT', 'SELECT']);
    await provider.getDocumentsByBusinessIdLoader.load('b5');
    expect(statements).toEqual(['SELECT', 'SELECT', 'SELECT']);
    await provider.getDocumentByHash.load(123);
    expect(statements).toEqual(['SELECT', 'SELECT', 'SELECT', 'SELECT']);
  });

  // A merge does this in a transaction, where a read could wait for one that waits for the merge
  it('moves the documents of a charge without a read, and forgets what it knew of them', async () => {
    await provider.replaceDocumentsChargeId({ replaceChargeID: 'c2', assertChargeID: 'c1' });
    await settle();
    expect(statements).toEqual(['UPDATE']);

    readDuringNextStatement(() =>
      provider.getDocumentsByChargeIdLoader.loadMany(['c1', 'c2']),
    );
    await provider.replaceDocumentsChargeId({ replaceChargeID: 'c2', assertChargeID: 'c1' });
    statements = [];

    await provider.getDocumentsByIdLoader.load('d2');
    await provider.getDocumentsByChargeIdLoader.load('c1');
    await provider.getDocumentsByChargeIdLoader.load('c2');
    expect(statements).toEqual(['SELECT', 'SELECT', 'SELECT']);
  });
});
