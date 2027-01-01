import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ContractsProvider } from '../../../contracts/providers/contracts.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { DocumentIssueAttemptsProvider } from '../../providers/document-issue-attempts.provider.js';
import { IssuedDocumentsProvider } from '../../providers/issued-documents.provider.js';
import { documentsIssuingResolvers } from '../documents-issuing.resolver.js';

vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

const OWNER = 'owner';
const contract = (client_id: string, overrides: object = {}) => ({
  id: `contract of ${client_id}`,
  owner_id: OWNER,
  client_id,
  product: 'hive',
  plan: 'pro',
  billing_cycle: 'monthly',
  amount: 100,
  currency: 'USD',
  document_type: 'PROFORMA',
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  is_active: true,
  ...overrides,
});
const CONTRACTS = [
  contract('zebra'),
  contract('apple'),
  contract('mango', { plan: null }),
  contract('pear'),
  contract('retired', { is_active: false }),
];
const loader = (load: (id: string) => unknown) => ({ load: vi.fn(async (id: string) => load(id)) });

const documents = loader(id =>
  id === 'zebra'
    ? [
        {
          id: 'document',
          owner_id: OWNER,
          debtor_id: id,
          type: 'PROFORMA',
          status: 'OPEN',
          date: '2026-12-01',
          description: 'GraphQL Hive Pro Plan - November 2026',
          total_amount: 100,
          currency_code: 'USD',
        },
      ]
    : [],
);
const attempts = loader(() => [
  {
    contract_id: 'contract of pear',
    billing_period: '2026-11-01',
    external_id: null,
    is_here: false,
  },
]);
const PROVIDERS = new Map<unknown, unknown>([
  [DocumentIssueAttemptsProvider, { getAttemptsByOwnerIdLoader: attempts }],
  [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: OWNER }) }],
  [ContractsProvider, { getContractsByAdminBusinessIdLoader: loader(() => CONTRACTS) }],
  [IssuedDocumentsProvider, { getIssuedDocumentsByClientIdLoader: documents }],
  [
    ClientsProvider,
    {
      getClientByIdLoader: loader(id => ({
        business_id: id,
        integrations: { greenInvoiceId: '0f0b1f0e-8d0c-4a58-9d0b-3b1f9a4f2c11' },
      })),
    },
  ],
  [BusinessesProvider, { getBusinessByIdLoader: loader(id => ({ id, name: id })) }],
]);
const injector = { get: (provider: unknown) => PROVIDERS.get(provider) } as Injector;

describe('contractsBilling', () => {
  it('lists the active contracts by client, each with its own status, and counts them', async () => {
    const { Query, ContractsBilling } = documentsIssuingResolvers as unknown as Record<
      string,
      Record<string, (parent: unknown, args: unknown, context: unknown) => unknown>
    >;
    const billing = (await Query.contractsBilling(
      {},
      { issueMonth: '2026-11-15' },
      { injector },
    )) as { contracts: { contract: { client_id: string }; status: string }[] };
    expect(billing.contracts.map(row => [row.contract.client_id, row.status])).toEqual([
      ['apple', 'TO_ISSUE'],
      // One that cannot be billed does not fail the others
      ['mango', 'BLOCKED'],
      // Sent, and not answered
      ['pear', 'PENDING'],
      ['zebra', 'ISSUED'],
    ]);
    // A document that is saved meanwhile is then among the documents
    expect(attempts.load.mock.invocationCallOrder[0]).toBeLessThan(
      documents.load.mock.invocationCallOrder[0]!,
    );
    expect(documents.load).not.toHaveBeenCalledWith('retired');
    const field = (name: string) => ContractsBilling[name](billing, {}, { injector });
    expect(field('documentsDate')).toBe('2026-12-01');
    expect(field('outstandingCount')).toBe(3);
    expect(field('dueCount')).toBe(4);
  });
});
