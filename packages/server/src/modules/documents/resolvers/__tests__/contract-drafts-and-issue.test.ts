import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { GreenInvoiceClientProvider } from '../../../app-providers/green-invoice-client.js';
import { ContractsProvider } from '../../../contracts/providers/contracts.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { convertDocumentInputIntoGreenInvoiceInput } from '../../../green-invoice/helpers/green-invoice.helper.js';
import { executeDocumentIssue } from '../../helpers/issue-document.helper.js';
import { documentsIssuingResolvers } from '../documents-issuing.resolver.js';

/**
 * The drafts made from contracts (the monthly batch on the Issue Documents screen, the contracts'
 * Issue Documents dialog, and a client's "issue from contract" button), and the mutations that issue
 * a document or preview it in Green Invoice.
 */

vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

vi.mock('../../../green-invoice/helpers/green-invoice.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  convertDocumentInputIntoGreenInvoiceInput: vi.fn(async () => ({ converted: true })),
}));

vi.mock('../../helpers/issue-document.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  executeDocumentIssue: vi.fn(),
}));

const OWNER = 'bb000000-0000-4000-8000-0000000000aa';
const LOCAL_CLIENT = 'bb000000-0000-4000-8000-0000000000c1';
const FOREIGN_CLIENT = 'bb000000-0000-4000-8000-0000000000c2';
const ISSUE_MONTH = '2026-11-01';

type Contract = Record<string, unknown>;

function contract(id: string, overrides: Contract = {}): Contract {
  return {
    id,
    client_id: FOREIGN_CLIENT,
    product: 'hive',
    plan: 'enterprise',
    billing_cycle: 'monthly',
    amount: 2000,
    currency: 'USD',
    document_type: 'INVOICE',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    purchase_orders: [],
    remarks: null,
    is_active: true,
    ...overrides,
  };
}

const businesses: Record<string, object> = {
  [LOCAL_CLIENT]: { id: LOCAL_CLIENT, country: 'ISR', exempt_dealer: false },
  [FOREIGN_CLIENT]: { id: FOREIGN_CLIENT, country: 'USA', exempt_dealer: false },
};

let contracts: Contract[];
const previewDocuments = vi.fn();

beforeEach(() => {
  contracts = [];
  previewDocuments.mockReset();
  vi.mocked(executeDocumentIssue).mockReset();
});

function context(): GraphQLModules.Context {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ locality: 'ISR', ownerId: OWNER }) },
    ],
    [
      ContractsProvider,
      {
        getAllOpenContracts: async () => contracts,
        getContractsByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => contracts.find(c => c.id === id) ?? new Error(`no contract ${id}`)),
        },
        getContractsByClientIdLoader: {
          load: async (clientId: string) => contracts.filter(c => c.client_id === clientId),
        },
      },
    ],
    [BusinessesProvider, { getBusinessByIdLoader: { load: async (id: string) => businesses[id] } }],
    [
      ClientsProvider,
      {
        getClientByIdLoader: {
          load: async (id: string) => ({
            business_id: id,
            integrations: { greenInvoiceId: 'ee000000-0000-4000-8000-0000000000e1' },
          }),
        },
      },
    ],
    [GreenInvoiceClientProvider, { previewDocuments }],
  ]);
  const injector = {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`unexpected provider ${String(token)}`);
      }
      return providers.get(token);
    },
  } as unknown as Injector;
  return { injector } as unknown as GraphQLModules.Context;
}

type Draft = {
  type: string;
  date: string;
  description: string;
  vatType: string;
  income: { price: number; vatType: string }[];
};

const query = documentsIssuingResolvers.Query as unknown as Record<
  'periodicalDocumentDrafts' | 'periodicalDocumentDraftsByContracts',
  (parent: unknown, args: object, context: GraphQLModules.Context) => Promise<Draft[]>
> &
  Record<
    'clientMonthlyChargeDraft',
    (parent: unknown, args: object, context: GraphQLModules.Context) => Promise<Draft>
  >;

const mutation = documentsIssuingResolvers.Mutation as unknown as Record<
  'issueGreenInvoiceDocuments' | 'issueGreenInvoiceDocument' | 'previewDocument',
  (parent: unknown, args: object, context: GraphQLModules.Context) => Promise<unknown>
>;

describe('periodicalDocumentDrafts', () => {
  it('drafts the month’s invoice of every open monthly contract, and no annual one', async () => {
    contracts = [
      contract('monthly-1', { amount: 2000 }),
      contract('annual-1', { billing_cycle: 'annual' }),
      contract('monthly-2', { amount: 500, billing_cycle: 'MONTHLY', client_id: LOCAL_CLIENT }),
    ];

    const drafts = await query.periodicalDocumentDrafts({}, { issueMonth: ISSUE_MONTH }, context());

    expect(drafts.map(draft => draft.income[0]!.price)).toEqual([2000, 500]);
    expect(drafts.map(draft => draft.date)).toEqual(['2026-12-01', '2026-12-01']);
    // Local VAT for the local client only
    expect(drafts.map(draft => draft.vatType)).toEqual(['EXEMPT', 'MIXED']);
  });
});

describe('periodicalDocumentDraftsByContracts', () => {
  it('drafts the chosen contracts, annual ones included, and skips ids it cannot find', async () => {
    contracts = [contract('monthly-1'), contract('annual-1', { billing_cycle: 'annual' })];

    const drafts = await query.periodicalDocumentDraftsByContracts(
      {},
      { issueMonth: ISSUE_MONTH, contractIds: ['annual-1', 'missing'] },
      context(),
    );

    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.description).toMatch(/January 1st, 2026 → December 31st, 2026$/);
  });
});

describe('clientMonthlyChargeDraft', () => {
  const draftFor = (clientId: string) =>
    query.clientMonthlyChargeDraft({}, { clientId, issueMonth: ISSUE_MONTH }, context());

  it('drafts the month’s invoice of the client’s one active contract', async () => {
    contracts = [
      contract('old', { client_id: LOCAL_CLIENT, is_active: false, amount: 100 }),
      contract('current', { client_id: LOCAL_CLIENT, amount: 2000 }),
    ];

    const draft = await draftFor(LOCAL_CLIENT);

    expect(draft).toMatchObject({ type: 'INVOICE', date: '2026-12-01', vatType: 'MIXED' });
    expect(draft.description).toMatch(/ - November 2026$/);
    expect(draft.income).toEqual([expect.objectContaining({ price: 2000, vatType: 'MIXED' })]);
  });

  it('refuses a client with no active contract, or with more than one', async () => {
    await expect(draftFor(LOCAL_CLIENT)).rejects.toThrow(
      `No active contracts found for client ID="${LOCAL_CLIENT}"`,
    );

    contracts = [contract('a', { client_id: LOCAL_CLIENT }), contract('b', { client_id: LOCAL_CLIENT })];
    await expect(draftFor(LOCAL_CLIENT)).rejects.toThrow(
      `Multiple active contracts found for client ID="${LOCAL_CLIENT}", cannot deduce which one to use`,
    );
  });

  // The VAT type is deduced against the client's own country instead of the owner's locality, so
  // every client that is not an exempt dealer is charged local VAT, abroad too. The monthly batch
  // (periodicalDocumentDrafts) drafts the same contract as EXEMPT. Expected to fail until this
  // draft deduces VAT as the batch does: flip to `it` then.
  it.fails('charges no local VAT to a client abroad, as the monthly batch does', async () => {
    contracts = [contract('current', { client_id: FOREIGN_CLIENT })];

    const draft = await draftFor(FOREIGN_CLIENT);

    expect(draft.vatType).toBe('EXEMPT');
  });
});

describe('issueGreenInvoiceDocuments', () => {
  it('issues every document, sending each by email, and lists the ones that failed by client', async () => {
    vi.mocked(executeDocumentIssue).mockImplementation(async (_injector, _owner, input) => {
      if ((input as { client?: { name?: string } }).client?.name === 'Failing Ltd') {
        throw new Error('Green Invoice refused it');
      }
      return undefined as never;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await mutation.issueGreenInvoiceDocuments(
      {},
      {
        generateDocumentsInfo: [
          { client: { id: 'c-1', name: 'Good Ltd' } },
          { client: { id: 'c-2', name: 'Failing Ltd' } },
          { client: { id: 'c-3', name: 'Other Ltd' } },
        ],
      },
      context(),
    );

    expect(executeDocumentIssue).toHaveBeenCalledTimes(3);
    // Issued for the owner, with an attachment, no charge to attach to, and the email sent
    expect(vi.mocked(executeDocumentIssue).mock.calls[0]).toEqual([
      expect.anything(),
      OWNER,
      { client: { id: 'c-1', name: 'Good Ltd' } },
      undefined,
      true,
      undefined,
      true,
    ]);
    expect(result).toEqual({ success: true, errors: ['Failing Ltd: Green Invoice refused it'] });
  });
});

describe('issueGreenInvoiceDocument', () => {
  it('issues the document onto the charge and returns the charge', async () => {
    vi.mocked(executeDocumentIssue).mockResolvedValue({ id: 'charge-1' } as never);

    await expect(
      mutation.issueGreenInvoiceDocument(
        {},
        { input: { type: 'RECEIPT' }, chargeId: 'charge-1', emailContent: 'Thanks' },
        context(),
      ),
    ).resolves.toEqual({ id: 'charge-1' });
    // Sends no email unless asked to
    expect(vi.mocked(executeDocumentIssue).mock.calls[0]).toEqual([
      expect.anything(),
      OWNER,
      { type: 'RECEIPT' },
      'Thanks',
      undefined,
      'charge-1',
      false,
    ]);
  });

  it('fails when no charge comes back', async () => {
    vi.mocked(executeDocumentIssue).mockResolvedValue(undefined as never);

    await expect(
      mutation.issueGreenInvoiceDocument({}, { input: { type: 'RECEIPT' } }, context()),
    ).rejects.toThrow('Failed to issue document');
  });
});

describe('previewDocument', () => {
  const preview = (input: object = { type: 'RECEIPT' }) =>
    mutation.previewDocument({}, { input }, context());

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns the file Green Invoice renders for the converted input', async () => {
    previewDocuments.mockResolvedValue({ file: 'base64-pdf' });

    await expect(preview()).resolves.toBe('base64-pdf');
    expect(convertDocumentInputIntoGreenInvoiceInput).toHaveBeenCalledWith(
      { type: 'RECEIPT' },
      expect.anything(),
    );
    expect(previewDocuments).toHaveBeenCalledWith({ input: { converted: true } });
  });

  it('passes on what Green Invoice says is wrong with the document', async () => {
    previewDocuments.mockResolvedValue({ errorMessage: 'Client email is missing' });
    await expect(preview()).rejects.toThrow(
      'Failed to generate document preview, Green Invoice returned: Client email is missing',
    );

    previewDocuments.mockRejectedValue(
      new GraphQLError('Bad request', {
        extensions: { response: { status: 400, body: { errorMessage: 'Amount must be positive' } } },
      }),
    );
    await expect(preview()).rejects.toThrow(
      'Failed to generate document preview, Green Invoice returned: Amount must be positive',
    );
  });

  it('fails plainly when there is no preview, or it has no file', async () => {
    previewDocuments.mockResolvedValue(null);
    await expect(preview()).rejects.toThrow('Failed to generate document preview');

    previewDocuments.mockResolvedValue({ id: 'gi-1' });
    await expect(preview()).rejects.toThrow('Document preview does not contain a file');
  });

  it('hides an unexpected error behind a plain message', async () => {
    previewDocuments.mockRejectedValue(new Error('socket hang up'));

    await expect(preview()).rejects.toThrow(/^Error generating document preview$/);
  });

  it('refuses a cancelling link on anything but a credit invoice, before asking Green Invoice', async () => {
    await expect(
      preview({ type: 'RECEIPT', linkType: 'CANCEL', linkedDocumentIds: ['gi-1'] }),
    ).rejects.toThrow();
    expect(previewDocuments).not.toHaveBeenCalled();
  });
});
