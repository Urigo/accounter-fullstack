import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeTypeEnum, MissingChargeInfo } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { SecurityExecutionChargesProvider } from '../../../foreign-securities/providers/security-execution-charges.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import { ChargeTagsProvider } from '../../../tags/providers/charge-tags.provider.js';
import type { IGetChargesByIdsResult } from '../../types.js';
import { getChargeType } from '../charge-type.js';
import { getChargeBusinesses, getChargeTransactionsMeta } from '../common.helper.js';
import { validateCharge } from '../validate.helper.js';

vi.mock('../charge-type.js', () => ({ getChargeType: vi.fn() }));
vi.mock('../common.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../common.helper.js')>()),
  getChargeBusinesses: vi.fn(),
  getChargeTaxCategoryId: vi.fn(async () => 'tax-category-fees-paid'),
  getChargeTransactionsMeta: vi.fn(),
  getChargeDocumentsMeta: vi.fn(async () => ({
    documentsVatAmount: 0,
    invoiceCount: 1,
    receiptCount: 0,
  })),
}));

// Synthetic values only
const VENDOR = 'business-foreign-vendor';

const charge = {
  id: 'charge-fees-paid-from-credits',
  owner_id: 'owner-business',
  user_description: 'Fees paid from prepaid credits',
} as IGetChargesByIdsResult;

const document = (total_amount: number | null) => ({
  id: `document-${total_amount}`,
  type: 'INVOICE',
  total_amount,
  vat_amount: 0,
  serial_number: 'INV-1',
  date: new Date('2026-01-01'),
  currency_code: 'USD',
  debtor_id: charge.owner_id,
  creditor_id: VENDOR,
  charge_id: charge.id,
});

/** A ledger record debiting one entity and crediting another, in local currency */
const ledgerRecord = (debit: string, credit: string, local: number) => ({
  charge_id: charge.id,
  debit_entity1: debit,
  debit_local_amount1: String(local),
  debit_entity2: null,
  debit_local_amount2: null,
  credit_entity1: credit,
  credit_local_amount1: String(local),
  credit_entity2: null,
  credit_local_amount2: null,
});

function makeInjector(
  documents: ReturnType<typeof document>[],
  settlement: {
    miscExpenses?: unknown[];
    ledgerRecords?: ReturnType<typeof ledgerRecord>[];
  } = {},
) {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          general: { taxCategories: { generalFeeTaxCategoryId: 'tax-category-general-fees' } },
          foreignSecurities: { foreignSecuritiesBusinessId: null },
          locality: 'ISR',
        }),
      },
    ],
    [
      SecurityExecutionChargesProvider,
      { linkedExecutionIdsByChargeIdLoader: { load: async () => [] } },
    ],
    [
      BusinessesProvider,
      { getBusinessByIdLoader: { load: async (id: string) => ({ id, country: 'USA' }) } },
    ],
    [DocumentsProvider, { getDocumentsByChargeIdLoader: { load: async () => documents } }],
    [ChargeTagsProvider, { getTagsByChargeIDLoader: { load: async () => [{ id: 'tag' }] } }],
    [
      MiscExpensesProvider,
      { getExpensesByChargeIdLoader: { load: async () => settlement.miscExpenses ?? [] } },
    ],
    [
      LedgerProvider,
      { getLedgerRecordsByChargesIdLoader: { load: async () => settlement.ledgerRecords ?? [] } },
    ],
  ]);
  // a fresh injector per test, since validation is memoized per injector
  return {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`Unexpected provider token: ${String(token)}`);
      }
      return providers.get(token);
    },
  } as unknown as Injector;
}

describe('validateCharge — documents that total zero', () => {
  beforeEach(() => {
    vi.mocked(getChargeType).mockResolvedValue(ChargeTypeEnum.Common);
    vi.mocked(getChargeBusinesses).mockResolvedValue({
      allBusinessIds: [VENDOR],
      mainBusinessIds: [VENDOR],
      offsettingBusinessIds: [],
      spansSeveralSecurities: false,
      mainBusinessId: VENDOR,
    });
    vi.mocked(getChargeTransactionsMeta).mockResolvedValue({
      invalidTransactions: false,
      transactionsCount: 0,
    } as Awaited<ReturnType<typeof getChargeTransactionsMeta>>);
  });

  it('expects no transaction when every document totals zero', async () => {
    const result = await validateCharge(charge, makeInjector([document(0), document(0)]));

    expect(result).toEqual({ isValid: true, missingInfo: [] });
  });

  it('still expects a transaction when one document has an amount', async () => {
    const { missingInfo } = await validateCharge(
      charge,
      makeInjector([document(0), document(522.5)]),
    );

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });

  it('still expects a transaction when a document has no amount at all', async () => {
    const { missingInfo } = await validateCharge(charge, makeInjector([document(null)]));

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });

  it('still expects a transaction when the charge has no documents', async () => {
    const { missingInfo } = await validateCharge(charge, makeInjector([]));

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });

  it('still checks the transactions a charge does hold', async () => {
    vi.mocked(getChargeTransactionsMeta).mockResolvedValue({
      invalidTransactions: true,
      transactionsCount: 1,
    } as Awaited<ReturnType<typeof getChargeTransactionsMeta>>);

    const { missingInfo } = await validateCharge(charge, makeInjector([document(0)]));

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });
});

describe('validateCharge — invoices settled without a transaction', () => {
  // a USD 750 invoice paid from a prepaid balance: Dr fees / Cr vendor for the invoice, and a misc
  // expense Dr vendor / Cr prepaid balance for the payment, a day apart, so a small exchange-rate
  // record closes the vendor in local currency
  const FEES = 'tax-category-fees';
  const PREPAID = 'tax-category-prepaid-balance';
  const EXCHANGE = 'tax-category-exchange-rates';
  const prepaidPayment = { id: 'misc-prepaid', charge_id: charge.id };

  beforeEach(() => {
    vi.mocked(getChargeType).mockResolvedValue(ChargeTypeEnum.Common);
    vi.mocked(getChargeBusinesses).mockResolvedValue({
      allBusinessIds: [VENDOR],
      mainBusinessIds: [VENDOR],
      offsettingBusinessIds: [],
      spansSeveralSecurities: false,
      mainBusinessId: VENDOR,
    });
    vi.mocked(getChargeTransactionsMeta).mockResolvedValue({
      invalidTransactions: false,
      transactionsCount: 0,
    } as Awaited<ReturnType<typeof getChargeTransactionsMeta>>);
  });

  it('expects no transaction when the misc expenses leave the counterparty at zero', async () => {
    const result = await validateCharge(
      charge,
      makeInjector([document(750)], {
        miscExpenses: [prepaidPayment],
        ledgerRecords: [
          ledgerRecord(FEES, VENDOR, 2700),
          ledgerRecord(VENDOR, PREPAID, 2707.5),
          ledgerRecord(EXCHANGE, VENDOR, 7.5),
        ],
      }),
    );

    expect(result).toEqual({ isValid: true, missingInfo: [] });
  });

  it('still expects a transaction when the counterparty is left open', async () => {
    const { missingInfo } = await validateCharge(
      charge,
      makeInjector([document(750)], {
        miscExpenses: [prepaidPayment],
        ledgerRecords: [ledgerRecord(FEES, VENDOR, 2700), ledgerRecord(VENDOR, PREPAID, 1000)],
      }),
    );

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });

  it('still expects a transaction when the ledger does not touch the counterparty', async () => {
    const { missingInfo } = await validateCharge(
      charge,
      makeInjector([document(750)], {
        miscExpenses: [prepaidPayment],
        ledgerRecords: [ledgerRecord(FEES, PREPAID, 2700)],
      }),
    );

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });

  it('expects no transaction for an invoice cancelled by its credit note', async () => {
    // an invoice and its credit note, valued at different rates, with the exchange-rate record that
    // closes the vendor in local currency: nothing is left to pay, and no misc expense paid it
    const result = await validateCharge(
      charge,
      makeInjector([document(750)], {
        ledgerRecords: [
          ledgerRecord(FEES, VENDOR, 2700),
          ledgerRecord(VENDOR, FEES, 2600),
          ledgerRecord(VENDOR, EXCHANGE, 100),
        ],
      }),
    );

    expect(result).toEqual({ isValid: true, missingInfo: [] });
  });

  it('still expects a transaction for a cancelled invoice whose rate difference is not booked', async () => {
    const { missingInfo } = await validateCharge(
      charge,
      makeInjector([document(750)], {
        ledgerRecords: [ledgerRecord(FEES, VENDOR, 2700), ledgerRecord(VENDOR, FEES, 2600)],
      }),
    );

    expect(missingInfo).toContain(MissingChargeInfo.Transactions);
  });
});
