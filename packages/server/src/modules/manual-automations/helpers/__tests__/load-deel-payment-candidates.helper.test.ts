import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DEFAULT_DEEL_BUSINESS_ID } from '../../../deel/helpers/deel.helper.js';
import { DeelInvoicesProvider } from '../../../deel/providers/deel-invoices.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { loadDeelPaymentMergeCandidates } from '../load-deel-payment-candidates.helper.js';

const OWNER = 'owner-1';
const TENANT_DEEL = 'tenant-deel-business';
const RECEIPT_CHARGE = 'charge-receipt';
const TRANSFER_CHARGE = 'charge-transfer';

type Scenario = {
  /** The Deel business set on the tenant's Deel integration; none set when null */
  integrationBusinessId: string | null;
  /** The Deel business the sync filed the receipt's invoice document under */
  documentBusinessId: string;
  documentDate: string;
  /** When Deel issued the invoice, as stored on its record */
  issuedAt: string;
  /** The counterparty of the bank transfer */
  transferBusinessId: string;
};

function buildInjector(scenario: Scenario) {
  const document = {
    id: 'doc-1',
    charge_id: RECEIPT_CHARGE,
    type: 'INVOICE',
    creditor_id: scenario.documentBusinessId,
    debtor_id: OWNER,
    date: scenario.documentDate,
  };
  const record = {
    document_id: document.id,
    owner_id: OWNER,
    payment_id: 'payment-1',
    payment_currency: 'USD',
    total_payment_currency: '1000.00',
    paid_at: new Date('2026-03-10T08:00:00Z'),
    issued_at: new Date(scenario.issuedAt),
    status: 'paid',
  };
  const transfer = {
    id: 'transaction-1',
    charge_id: TRANSFER_CHARGE,
    account_id: 'account-1',
    business_id: scenario.transferBusinessId,
    currency: 'USD',
    amount: '-1000.00',
    event_date: '2026-03-09',
    is_fee: false,
  };
  const transactionsByCharge: Record<string, unknown[]> = {
    [RECEIPT_CHARGE]: [],
    [TRANSFER_CHARGE]: [transfer],
  };
  const documentsByCharge: Record<string, unknown[]> = {
    [RECEIPT_CHARGE]: [document],
    [TRANSFER_CHARGE]: [],
  };

  const providers = new Map<unknown, unknown>([
    [
      ProviderCredentialsProvider,
      {
        getProviderStatuses: async () => [
          { provider: 'deel', configuredAt: '', businessId: scenario.integrationBusinessId },
        ],
      },
    ],
    [
      DeelInvoicesProvider,
      {
        getReceiptToCharge: async () => new Map([[record.payment_id, RECEIPT_CHARGE]]),
        // Like the query: the records issued within [from, to]
        getInvoicesByIssueDates: async (from: Date, to: Date) =>
          record.issued_at >= from && record.issued_at <= to ? [record] : [],
      },
    ],
    [
      ChargesProvider,
      {
        getChargeByIdLoader: {
          loadMany: async (ids: string[]) => ids.map(id => ({ id, owner_id: OWNER })),
        },
      },
    ],
    [
      TransactionsProvider,
      {
        transactionsByChargeIDLoader: {
          loadMany: async (ids: string[]) => ids.map(id => transactionsByCharge[id] ?? []),
        },
        getTransactionsByFilters: async () => [transfer],
      },
    ],
    [
      DocumentsProvider,
      {
        getDocumentsByChargeIdLoader: {
          loadMany: async (ids: string[]) => ids.map(id => documentsByCharge[id] ?? []),
        },
      },
    ],
    [
      FinancialAccountsProvider,
      {
        getFinancialAccountByAccountIDLoader: {
          loadMany: async (ids: string[]) => ids.map(() => ({ type: 'BANK_ACCOUNT' })),
        },
      },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const matchingScenario: Scenario = {
  integrationBusinessId: TENANT_DEEL,
  documentBusinessId: TENANT_DEEL,
  documentDate: '2026-03-10',
  issuedAt: '2026-03-10T09:00:00Z',
  transferBusinessId: TENANT_DEEL,
};

describe('loadDeelPaymentMergeCandidates', () => {
  it("pairs a receipt with a transfer to the tenant's Deel business", async () => {
    const candidates = await loadDeelPaymentMergeCandidates(
      buildInjector(matchingScenario),
      OWNER,
    );

    expect(candidates.receipts).toEqual([
      {
        chargeId: RECEIPT_CHARGE,
        paymentId: 'payment-1',
        currency: 'USD',
        totalCents: 100_000,
        date: '2026-03-10',
      },
    ]);
    expect(candidates.transfers).toEqual([
      {
        chargeId: TRANSFER_CHARGE,
        transactionId: 'transaction-1',
        currency: 'USD',
        amountCents: -100_000,
        date: '2026-03-09',
      },
    ]);
  });

  it.each([
    // 00:30 in Israel on 2026-03-10, still 2026-03-09 in UTC: the sync dates it the tenant's day
    ['issued just after midnight in the tenant timezone', '2026-03-09T22:30:00Z'],
    // 01:30 in Israel on 2026-03-11: a document recorded before tenant-day dating has its UTC day
    ['dated on the UTC day of its issue', '2026-03-10T23:30:00Z'],
  ])('finds the invoice record of a document %s', async (_, issuedAt) => {
    const candidates = await loadDeelPaymentMergeCandidates(
      buildInjector({ ...matchingScenario, issuedAt }),
      OWNER,
    );

    expect(candidates.receipts.map(receipt => receipt.chargeId)).toEqual([RECEIPT_CHARGE]);
  });

  it('uses the default Deel business when the integration has none set', async () => {
    const candidates = await loadDeelPaymentMergeCandidates(
      buildInjector({
        ...matchingScenario,
        integrationBusinessId: null,
        documentBusinessId: DEFAULT_DEEL_BUSINESS_ID,
        transferBusinessId: DEFAULT_DEEL_BUSINESS_ID,
      }),
      OWNER,
    );

    expect(candidates.receipts).toHaveLength(1);
    expect(candidates.transfers).toHaveLength(1);
  });

  it("does not count a transfer to another business as paying the tenant's Deel receipt", async () => {
    const candidates = await loadDeelPaymentMergeCandidates(
      buildInjector({ ...matchingScenario, transferBusinessId: DEFAULT_DEEL_BUSINESS_ID }),
      OWNER,
    );

    expect(candidates.receipts).toHaveLength(1);
    expect(candidates.transfers).toEqual([]);
  });
});
