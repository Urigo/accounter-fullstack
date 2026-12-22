import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { GreenInvoiceClientProvider } from '../../../app-providers/green-invoice-client.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { DocumentsProvider } from '../../providers/documents.provider.js';
import { IssuedDocumentsProvider } from '../../providers/issued-documents.provider.js';
import { documentsIssuingResolvers } from '../documents-issuing.resolver.js';

/**
 * A client pays an invoice in two transfers, on different days, with other clients' payments in
 * between. Receipts are numbered in the order they are issued and dated by the payment, so the
 * first transfer gets its receipt when it arrives, and that closes the invoice in Green Invoice.
 * The draft for the second transfer must be a receipt for that transfer alone: not a receipt for
 * both again, and not an invoice-receipt (the charge is already invoiced).
 */

vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeBusinesses: vi.fn(async () => ({ mainBusinessId: CLIENT })),
  getChargeDocumentsMeta: vi.fn(async () => ({ documentsCurrency: 'USD' })),
}));

vi.mock('../../helpers/issue-document.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  deduceVatTypeFromBusiness: vi.fn(async () => 'EXEMPT'),
  // The payment lines need bank account lookups; what matters here is which transactions they are
  getPaymentsFromTransactions: vi.fn(
    async (_injector: unknown, transactions: { id: string; amount: string }[]) =>
      transactions.map(tx => ({ transactionId: tx.id, price: Number(tx.amount) })),
  ),
}));

const OWNER = 'bb000000-0000-4000-8000-0000000000aa';
const CLIENT = 'bb000000-0000-4000-8000-0000000000cc';
const SWIFT = 'bb000000-0000-4000-8000-0000000000ff';
const CHARGE = 'cc000000-0000-4000-8000-000000000001';
const INVOICE = 'dd000000-0000-4000-8000-000000000001';
const RECEIPT = 'dd000000-0000-4000-8000-000000000002';
const REPLACED_INVOICE = 'dd000000-0000-4000-8000-000000000003';
const CREDIT_NOTE = 'dd000000-0000-4000-8000-000000000004';

function transaction(id: string, amount: string, date: string, businessId = CLIENT) {
  return {
    id,
    amount,
    currency: 'USD',
    business_id: businessId,
    is_fee: businessId === SWIFT,
    event_date: date,
    debit_date: date,
    debit_date_override: null,
    source_description: `Transfer ${id}`,
  };
}

const TRANSACTIONS = [
  transaction('fee-1', '0', '2026-12-09', SWIFT),
  transaction('first', '1930.41', '2026-12-09'),
  transaction('second', '869.59', '2026-12-17'),
  transaction('fee-2', '0', '2026-12-17', SWIFT),
];

const invoice = {
  id: INVOICE,
  charge_id: CHARGE,
  type: 'INVOICE',
  serial_number: '50001',
  total_amount: 2800,
  currency_code: 'USD',
  creditor_id: OWNER,
  debtor_id: CLIENT,
};
const firstReceipt = {
  id: RECEIPT,
  charge_id: CHARGE,
  type: 'RECEIPT',
  serial_number: '80001',
  total_amount: 1930.41,
  currency_code: 'USD',
  creditor_id: OWNER,
  debtor_id: CLIENT,
};

let documents: (typeof invoice)[];
let issuedStatuses: Record<string, 'OPEN' | 'CLOSED' | 'CANCELLED_BY_OTHER_DOC'>;
const greenInvoiceLoad = vi.fn();

function context(): GraphQLModules.Context {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          defaultCryptoConversionFiatCurrency: 'USD',
          financialAccounts: { swiftBusinessId: SWIFT },
          locality: 'ISR',
        }),
      },
    ],
    [
      ChargesProvider,
      { getChargeByIdLoader: { load: async () => ({ id: CHARGE, owner_id: OWNER }) } },
    ],
    [DocumentsProvider, { getDocumentsByChargeIdLoader: { load: async () => documents } }],
    [TransactionsProvider, { transactionsByChargeIDLoader: { load: async () => TRANSACTIONS } }],
    [
      IssuedDocumentsProvider,
      {
        getIssuedDocumentsByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => ({ id, external_id: `gi-${id}`, status: issuedStatuses[id] })),
        },
      },
    ],
    [
      ClientsProvider,
      {
        getClientByIdLoader: {
          load: async () => ({
            business_id: CLIENT,
            remark: 'Purchase Order #PO00001',
            integrations: { greenInvoiceId: 'ee000000-0000-4000-8000-000000000001' },
          }),
        },
      },
    ],
    [GreenInvoiceClientProvider, { documentLoader: { load: greenInvoiceLoad } }],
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
  remarks?: string | null;
  linkedDocumentIds?: string[];
  linkType?: string;
  date?: string;
  income?: { price: number }[];
  payment?: { transactionId: string; price: number }[];
};

async function draftByCharge(): Promise<Draft> {
  const query = documentsIssuingResolvers.Query as unknown as {
    newDocumentDraftByCharge: (
      parent: unknown,
      args: { chargeId: string },
      context: GraphQLModules.Context,
    ) => Promise<Draft>;
  };
  return query.newDocumentDraftByCharge({}, { chargeId: CHARGE }, context());
}

beforeEach(() => {
  greenInvoiceLoad.mockReset();
  issuedStatuses = { [INVOICE]: 'CLOSED', [RECEIPT]: 'CLOSED' };
});

describe('newDocumentDraftByCharge for an invoice paid in two transfers', () => {
  it('drafts a receipt for the second transfer once the first has its receipt', async () => {
    documents = [invoice, firstReceipt];

    const draft = await draftByCharge();

    expect(draft.type).toBe('RECEIPT');
    expect(draft.date).toBe('2026-12-17');
    expect(draft.payment).toEqual([{ transactionId: 'second', price: 869.59 }]);
    expect(draft.income?.map(line => line.price)).toEqual([869.59]);
    expect(greenInvoiceLoad).not.toHaveBeenCalled();
    // It settles the same invoice as the first receipt, not the client's default remark
    expect(draft).toMatchObject({
      remarks: 'Receipt for Tax Invoice 50001',
      linkedDocumentIds: [`gi-${INVOICE}`],
      linkType: 'LINK',
    });
  });

  it('names only the invoice still in force when an earlier one was replaced', async () => {
    documents = [
      { ...invoice, id: REPLACED_INVOICE, serial_number: '50000' },
      {
        ...invoice,
        id: CREDIT_NOTE,
        type: 'CREDIT_INVOICE',
        serial_number: '70001',
        creditor_id: CLIENT,
        debtor_id: OWNER,
      },
      invoice,
      firstReceipt,
    ];
    issuedStatuses = {
      [REPLACED_INVOICE]: 'CANCELLED_BY_OTHER_DOC',
      [CREDIT_NOTE]: 'CLOSED',
      [INVOICE]: 'CLOSED',
      [RECEIPT]: 'CLOSED',
    };

    const draft = await draftByCharge();

    expect(draft).toMatchObject({
      type: 'RECEIPT',
      remarks: 'Receipt for Tax Invoice 50001',
      linkedDocumentIds: [`gi-${INVOICE}`],
    });
  });

  it('drafts a receipt for both transfers when neither has one yet', async () => {
    documents = [invoice];

    const draft = await draftByCharge();

    expect(draft.type).toBe('RECEIPT');
    expect(draft.date).toBe('2026-12-17');
    expect(draft.payment?.map(payment => payment.transactionId)).toEqual(['first', 'second']);
  });
});

describe('ChargeMetadata.paymentsAwaitingReceipt', () => {
  async function awaiting(): Promise<string[]> {
    const metadata = documentsIssuingResolvers.ChargeMetadata as unknown as {
      paymentsAwaitingReceipt: (
        parent: unknown,
        args: unknown,
        context: GraphQLModules.Context,
      ) => Promise<string[]>;
    };
    return metadata.paymentsAwaitingReceipt({ id: CHARGE, owner_id: OWNER }, {}, context());
  }

  it('lists the transfer no receipt covers yet', async () => {
    documents = [invoice, firstReceipt];
    await expect(awaiting()).resolves.toEqual(['second']);
  });

  it('is empty once both transfers have their receipts', async () => {
    documents = [invoice, firstReceipt, { ...firstReceipt, id: 'r2', total_amount: 869.59 }];
    await expect(awaiting()).resolves.toEqual([]);
  });
});
