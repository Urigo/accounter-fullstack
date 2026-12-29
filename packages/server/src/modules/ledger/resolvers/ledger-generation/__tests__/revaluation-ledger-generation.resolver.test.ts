import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../../exchange-rates/providers/exchange.provider.js';
import { FinancialAccountsProvider } from '../../../../financial-accounts/providers/financial-accounts.provider.js';
import { TaxCategoriesProvider } from '../../../../financial-entities/providers/tax-categories.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { generateLedgerRecordsForExchangeRevaluation } from '../financial-ledger-generation/revaluation-ledger-generation.resolver.js';
import {
  expectGeneratedRecords,
  makeExchangeProvider,
  makeInjector,
  summarize,
} from './helpers/ledger-generation-mocks.js';

/*
 * The year-end exchange revaluation charge: it revalues the foreign-currency balance of each
 * financial account's tax category in the account's currency, and of each tax category flagged
 * `revalue_at_year_end` (credits and deposits held with a supplier) in every currency it holds,
 * against the exchange revaluation tax category. A foreign securities account's tax categories are
 * revalued against the securities exchange revaluation tax category instead, which is left out of
 * taxable income.
 *
 * Balances are credit minus debit, so an asset's is negative. All IDs, amounts and rates are made
 * up.
 */

vi.mock(
  '../../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js',
  () => ({ businessTransactionsSumFromLedgerRecords: vi.fn() }),
);

vi.mock('../../../helpers/misc-expenses-ledger.helper.js', () => ({
  generateMiscExpensesLedger: vi.fn(async () => []),
}));

vi.mock('../../../helpers/ledgrer-storage.helper.js', () => ({
  storeInitialGeneratedRecords: vi.fn(),
}));

const OWNER_ID = 'owner-business';
const REVALUATION_DATE = '2025-12-31';
const EXCHANGE_REVALUATION_ID = 'tax-category-exchange-revaluation';
const BANK_USD_ID = 'tax-category-bank-usd';
const BANK_ILS_ID = 'tax-category-bank-ils';
const CREDITS_ID = 'tax-category-supplier-credits';
const DEPOSITS_ID = 'tax-category-supplier-deposits';
const SECURITIES_EXCHANGE_REVALUATION_ID = 'tax-category-securities-exchange-revaluation';
const SECURITIES_USD_ID = 'tax-category-securities-usd';
const SECURITIES_LONG_TERM_USD_ID = 'tax-category-securities-long-term-usd';
const BANK_ACCOUNT_ID = 'financial-account-bank';
const SECURITIES_ACCOUNT_ID = 'financial-account-securities';

const charge = {
  id: 'charge-revaluation-2025',
  owner_id: OWNER_ID,
  user_description: `Revaluation charge for ${REVALUATION_DATE}`,
};

type TaxCategoryRow = {
  id: string;
  name: string;
  currency?: Currency;
  financial_account_id?: string;
};

const BANK_USD: TaxCategoryRow = {
  id: BANK_USD_ID,
  name: 'Bank USD',
  currency: Currency.Usd,
  financial_account_id: BANK_ACCOUNT_ID,
};
const BANK_ILS: TaxCategoryRow = {
  id: BANK_ILS_ID,
  name: 'Bank ILS',
  currency: Currency.Ils,
  financial_account_id: BANK_ACCOUNT_ID,
};
const SECURITIES_USD: TaxCategoryRow = {
  id: SECURITIES_USD_ID,
  name: 'Securities USD',
  currency: Currency.Usd,
  financial_account_id: SECURITIES_ACCOUNT_ID,
};
// the account's Long-Term Investments tax category, listed with the account's currency
const SECURITIES_LONG_TERM_USD: TaxCategoryRow = {
  id: SECURITIES_LONG_TERM_USD_ID,
  name: 'Long-Term Investments USD',
  currency: Currency.Usd,
  financial_account_id: SECURITIES_ACCOUNT_ID,
};
const FINANCIAL_ACCOUNTS = [
  { id: BANK_ACCOUNT_ID, type: 'BANK_ACCOUNT' },
  { id: SECURITIES_ACCOUNT_ID, type: 'FOREIGN_SECURITIES' },
];
const CREDITS: TaxCategoryRow = { id: CREDITS_ID, name: 'Supplier Credits' };
const DEPOSITS: TaxCategoryRow = { id: DEPOSITS_ID, name: 'Supplier Deposits' };

/** Ledger sums of one entity: `local` is its local balance, `foreign` its balance per currency */
function sums(
  businessId: string,
  local: number,
  foreign: Partial<Record<Currency, number>> = {},
): RawBusinessTransactionsSum {
  const result = Object.fromEntries(
    Object.values(Currency).map(currency => [currency, { credit: 0, debit: 0, total: 0 }]),
  ) as unknown as RawBusinessTransactionsSum;
  result.businessId = businessId;
  result.fingerprintTuples = [];
  result[Currency.Ils].total = local;
  for (const [currency, total] of Object.entries(foreign)) {
    result[currency as Currency].total = total;
  }
  return result;
}

async function generate({
  accounts,
  flagged,
  balances,
  securitiesTaxCategories = {
    FOREIGN_SECURITIES_EXCHANGE_REVALUATION: SECURITIES_EXCHANGE_REVALUATION_ID,
  },
}: {
  accounts: TaxCategoryRow[];
  flagged: TaxCategoryRow[];
  balances: RawBusinessTransactionsSum[];
  securitiesTaxCategories?: Record<string, string>;
}) {
  vi.mocked(businessTransactionsSumFromLedgerRecords).mockResolvedValue({
    __typename: 'BusinessTransactionsSumFromLedgerRecordsSuccessfulResult',
    businessTransactionsSum: balances,
  } as never);
  const injector = makeInjector(
    new Map<unknown, unknown>([
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({
            defaultLocalCurrency: Currency.Ils,
            general: { taxCategories: { exchangeRevaluationTaxCategoryId: EXCHANGE_REVALUATION_ID } },
            foreignSecurities: { taxCategories: securitiesTaxCategories },
          }),
        },
      ],
      [
        FinancialAccountsProvider,
        { getFinancialAccountsByOwnerIdLoader: { load: async () => FINANCIAL_ACCOUNTS } },
      ],
      [
        TaxCategoriesProvider,
        {
          taxCategoryByFinancialAccountOwnerIdsLoader: { load: async () => accounts },
          revaluedTaxCategoriesByOwnerIdLoader: { load: async () => flagged },
        },
      ],
      [
        ExchangeProvider,
        makeExchangeProvider([
          [Currency.Usd, REVALUATION_DATE, 3.5],
          [Currency.Eur, REVALUATION_DATE, 4],
        ]),
      ],
    ]),
  );
  return generateLedgerRecordsForExchangeRevaluation(
    charge as never,
    { insertLedgerRecordsIfNotExists: false },
    { injector } as never,
    {} as never,
  );
}

beforeEach(() => {
  vi.mocked(businessTransactionsSumFromLedgerRecords).mockReset();
});

describe('generateLedgerRecordsForExchangeRevaluation', () => {
  it('revalues the accounts and the flagged tax categories, each in its own currencies', async () => {
    const result = expectGeneratedRecords(
      await generate({
        accounts: [BANK_USD, BANK_ILS],
        flagged: [CREDITS, DEPOSITS],
        balances: [
          // 1,000 USD carried at 3.2: debited 300
          sums(BANK_USD_ID, -3200, { [Currency.Usd]: -1000 }),
          // 100 USD carried at 3.6: credited 10
          sums(CREDITS_ID, -360, { [Currency.Usd]: -100 }),
          // 1,000 USD (3,500) and 500 EUR (2,000), carried at 5,800: credited 300
          sums(DEPOSITS_ID, -5800, { [Currency.Usd]: -1000, [Currency.Eur]: -500 }),
        ],
      }),
    );

    expect(result.errors).toEqual([]);
    expect(result.records.map(summarize)).toEqual([
      expect.objectContaining({
        debit: BANK_USD_ID,
        credit: EXCHANGE_REVALUATION_ID,
        currency: Currency.Ils,
        localAmount: 300,
        invoiceDate: REVALUATION_DATE,
        description: 'Revaluation of account "Bank USD"',
      }),
      expect.objectContaining({
        debit: EXCHANGE_REVALUATION_ID,
        credit: CREDITS_ID,
        localAmount: 10,
        description: 'Revaluation of account "Supplier Credits" (USD -100.00 @ 3.5)',
      }),
      expect.objectContaining({
        debit: EXCHANGE_REVALUATION_ID,
        credit: DEPOSITS_ID,
        localAmount: 300,
        description: expect.stringMatching(
          /^Revaluation of account "Supplier Deposits" \(.*USD -1,000\.00 @ 3\.5.*\)$/,
        ),
      }),
    ]);
    expect(result.records[2].description).toContain('EUR -500.00 @ 4');

    // one balance query covers the foreign accounts and the flagged tax categories
    expect(businessTransactionsSumFromLedgerRecords).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(businessTransactionsSumFromLedgerRecords).mock.calls[0][1].filters,
    ).toMatchObject({
      businessIDs: [BANK_USD_ID, CREDITS_ID, DEPOSITS_ID],
      toDate: REVALUATION_DATE,
      includeRevaluation: false,
    });
  });

  it('revalues flagged tax categories when the business has no foreign account', async () => {
    const result = expectGeneratedRecords(
      await generate({
        accounts: [BANK_ILS],
        flagged: [CREDITS],
        balances: [sums(CREDITS_ID, -360, { [Currency.Usd]: -100 })],
      }),
    );
    expect(result.records.map(record => record.credit_entity1)).toEqual([CREDITS_ID]);
  });

  it("revalues a flagged account tax category once, as the account's", async () => {
    const result = expectGeneratedRecords(
      await generate({
        accounts: [BANK_USD],
        flagged: [{ id: BANK_USD_ID, name: 'Bank USD' }],
        balances: [sums(BANK_USD_ID, -3200, { [Currency.Usd]: -1000 })],
      }),
    );
    expect(result.records.map(summarize)).toEqual([
      expect.objectContaining({ debit: BANK_USD_ID, description: 'Revaluation of account "Bank USD"' }),
    ]);
  });

  it('reports a flagged tax category held in a currency with no rate, and books nothing for it', async () => {
    const result = expectGeneratedRecords(
      await generate({
        accounts: [],
        flagged: [DEPOSITS],
        balances: [sums(DEPOSITS_ID, -5000, { [Currency.Usd]: -1000, [Currency.Gbp]: -300 })],
      }),
    );
    expect(result.records).toEqual([]);
    expect(result.errors).toEqual([
      expect.stringContaining('"GBP": "Supplier Deposits" not revalued'),
    ]);
  });

  describe('securities holding accounts', () => {
    const balances = [
      // 1,000 USD carried at 3.2: debited 300
      sums(BANK_USD_ID, -3200, { [Currency.Usd]: -1000 }),
      // a lot of 1,000 USD bought at 3.4: debited 100
      sums(SECURITIES_USD_ID, -3400, { [Currency.Usd]: -1000 }),
      // 2,000 USD carried at 3.3: debited 400
      sums(SECURITIES_LONG_TERM_USD_ID, -6600, { [Currency.Usd]: -2000 }),
    ];

    it('revalues them into the securities exchange revaluation tax category, and a bank account in the same currency into the general one', async () => {
      const result = expectGeneratedRecords(
        await generate({
          accounts: [BANK_USD, SECURITIES_USD, SECURITIES_LONG_TERM_USD],
          flagged: [],
          balances,
        }),
      );

      expect(result.errors).toEqual([]);
      expect(result.missingSecuritiesTaxCategories).toEqual([]);
      expect(result.records.map(summarize)).toEqual([
        expect.objectContaining({
          debit: BANK_USD_ID,
          credit: EXCHANGE_REVALUATION_ID,
          localAmount: 300,
        }),
        expect.objectContaining({
          debit: SECURITIES_USD_ID,
          credit: SECURITIES_EXCHANGE_REVALUATION_ID,
          localAmount: 100,
          description: 'Revaluation of account "Securities USD"',
        }),
        expect.objectContaining({
          debit: SECURITIES_LONG_TERM_USD_ID,
          credit: SECURITIES_EXCHANGE_REVALUATION_ID,
          localAmount: 400,
          description: 'Revaluation of account "Long-Term Investments USD"',
        }),
      ]);
    });

    it('reverses a revaluation left with no units behind it into the same tax category', async () => {
      const result = expectGeneratedRecords(
        await generate({
          accounts: [SECURITIES_USD],
          flagged: [],
          // the lot was sold; last year's 200 credit revaluation is all that is left
          balances: [sums(SECURITIES_USD_ID, 200)],
        }),
      );
      expect(result.records.map(summarize)).toEqual([
        expect.objectContaining({
          debit: SECURITIES_USD_ID,
          credit: SECURITIES_EXCHANGE_REVALUATION_ID,
          localAmount: 200,
        }),
      ]);
    });

    it('keeps them on the general tax category and reports the missing key when it is not set', async () => {
      const result = expectGeneratedRecords(
        await generate({
          accounts: [BANK_USD, SECURITIES_USD, SECURITIES_LONG_TERM_USD],
          flagged: [],
          balances,
          securitiesTaxCategories: {},
        }),
      );

      expect(result.records.map(summarize)).toEqual([
        expect.objectContaining({ debit: BANK_USD_ID, credit: EXCHANGE_REVALUATION_ID }),
        expect.objectContaining({ debit: SECURITIES_USD_ID, credit: EXCHANGE_REVALUATION_ID }),
        expect.objectContaining({
          debit: SECURITIES_LONG_TERM_USD_ID,
          credit: EXCHANGE_REVALUATION_ID,
        }),
      ]);
      expect(result.missingSecuritiesTaxCategories).toEqual([
        'FOREIGN_SECURITIES_EXCHANGE_REVALUATION',
      ]);
      expect(result.errors).toEqual([
        expect.stringContaining(
          'Missing securities tax category "Exchange rate revaluation of investments (non-taxable)"',
        ),
      ]);
    });

    it('reports nothing missing when no securities account is revalued', async () => {
      const result = expectGeneratedRecords(
        await generate({
          accounts: [BANK_USD],
          flagged: [],
          balances: [sums(BANK_USD_ID, -3200, { [Currency.Usd]: -1000 })],
          securitiesTaxCategories: {},
        }),
      );
      expect(result.errors).toEqual([]);
      expect(result.missingSecuritiesTaxCategories).toEqual([]);
    });
  });

  it('generates an empty ledger, without an error, when there is nothing to revalue', async () => {
    const result = expectGeneratedRecords(
      await generate({ accounts: [BANK_ILS], flagged: [], balances: [] }),
    );
    expect(result.records).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.missingSecuritiesTaxCategories).toEqual([]);
    expect(businessTransactionsSumFromLedgerRecords).not.toHaveBeenCalled();
  });
});
