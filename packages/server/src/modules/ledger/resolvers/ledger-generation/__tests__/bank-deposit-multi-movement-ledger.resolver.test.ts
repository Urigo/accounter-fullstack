import { describe, expect, it } from 'vitest';
import type { Injector } from 'graphql-modules';
import { Currency } from '../../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { identifyInterestTransactionIds } from '../../../../bank-deposits/helpers/bank-deposit-interest.helper.js';
import {
  buildDepositTimeline,
  type DepositMovement,
} from '../../../../bank-deposits/helpers/deposit-timeline.helper.js';
import { BankDepositChargesProvider } from '../../../../bank-deposits/providers/bank-deposit-charges.provider.js';
import { DepositTimelineProvider } from '../../../../bank-deposits/providers/deposit-timeline.provider.js';
import { ChargesProvider } from '../../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../../charges/types.js';
import { DocumentsProvider } from '../../../../documents/providers/documents.provider.js';
import { ExchangeProvider } from '../../../../exchange-rates/providers/exchange.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../../../financial-entities/providers/tax-categories.provider.js';
import { SecurityBusinessesProvider } from '../../../../foreign-securities/providers/security-businesses.provider.js';
import { MiscExpensesProvider } from '../../../../misc-expenses/providers/misc-expenses.provider.js';
import { TransactionsProvider } from '../../../../transactions/providers/transactions.provider.js';
import { LedgerProvider } from '../../../providers/ledger.provider.js';
import { generateLedgerRecordsForBankDeposit } from '../bank-deposit-ledger-generation.resolver.js';
import {
  buildTransaction,
  expectGeneratedRecords,
  makeExchangeProvider,
  makeFinancialEntitiesProvider,
  makeInjector,
} from './helpers/ledger-generation-mocks.js';

/*
 * The ledger of one bank deposit charge that holds several movements: every deposit and withdrawal
 * is booked against the deposit, and only the bank's interest lines reach interest income. As in
 * the books, every line of the charge has the deposit business as its counterparty, and that
 * business' tax category is the interest income account.
 *
 * All ids and figures are made up; the descriptions are the bank's wording for these lines.
 */

const OWNER_ID = 'owner-business';
const DEPOSIT_ID = 'deposit-1';
const DEPOSIT_BUSINESS_ID = 'business-bank-deposit';
const BANK_ACCOUNT_ID = 'account-bank';
const BANK_ACCOUNT_TAX_CATEGORY_ID = 'tax-category-bank-account';
const INTEREST_INCOME_TAX_CATEGORY_ID = 'tax-category-deposit-interest-income';
const CHARGE_ID = 'c';

const DEPOSIT = 'הפקדה לפקדון TRASFER TO DEP';
const WITHDRAWAL = "משיכת פקדון DEPOSIT W'TRL";
const INTEREST = 'ריבית מפקדון DEPOSIT INT';

type Line = { id: string; chargeId: string; date: string; amount: number; description: string };

const opening: Line = {
  id: 'open',
  chargeId: 'opening',
  date: '2025-05-01',
  amount: -20_000,
  description: DEPOSIT,
};

const scenarios = {
  twoDeposits: [
    { id: 'd1', chargeId: CHARGE_ID, date: '2025-06-02', amount: -5000, description: DEPOSIT },
    { id: 'd2', chargeId: CHARGE_ID, date: '2025-06-04', amount: -3000, description: DEPOSIT },
  ],
  depositAndTwoWithdrawals: [
    { id: 'd1', chargeId: CHARGE_ID, date: '2025-06-02', amount: -10_000, description: DEPOSIT },
    { id: 'w1', chargeId: CHARGE_ID, date: '2025-06-05', amount: 2000, description: WITHDRAWAL },
    { id: 'w2', chargeId: CHARGE_ID, date: '2025-06-09', amount: 3000, description: WITHDRAWAL },
  ],
  twoWithdrawalsWithInterest: [
    opening,
    { id: 'w1', chargeId: CHARGE_ID, date: '2025-06-05', amount: 2000, description: WITHDRAWAL },
    { id: 'w1i', chargeId: CHARGE_ID, date: '2025-06-05', amount: 0.5, description: INTEREST },
    { id: 'w2', chargeId: CHARGE_ID, date: '2025-06-09', amount: 3000, description: WITHDRAWAL },
    { id: 'w2i', chargeId: CHARGE_ID, date: '2025-06-09', amount: 0.8, description: INTEREST },
  ],
} satisfies Record<string, Line[]>;

// passed as a variable, so a rule that does not read the description still accepts it
const lineAccessors = {
  getId: (line: Line) => line.id,
  getChargeId: (line: Line) => line.chargeId,
  getAmount: (line: Line) => line.amount,
  getDescription: (line: Line) => line.description,
};

/** The deposit's timeline, with principal and interest told apart by the shared rule */
function timelineOf(lines: Line[]) {
  const interestIds = identifyInterestTransactionIds(lines, lineAccessors);
  const movements: DepositMovement[] = lines.map(line => ({
    id: line.id,
    chargeId: line.chargeId,
    date: line.date as TimelessDateString,
    amount: line.amount,
    rate: 1,
    isPrincipal: !interestIds.has(line.id),
  }));
  return {
    ...buildDepositTimeline({
      currency: Currency.Ils,
      localCurrency: Currency.Ils,
      movements,
      isClosed: false,
    }),
    depositId: DEPOSIT_ID,
    currency: Currency.Ils,
    unmatchedTaxEvents: [],
  };
}

function chargeOf(chargeId: string): IGetChargesByIdsResult {
  return {
    id: chargeId,
    accountant_status: 'PENDING',
    created_at: new Date('2025-06-10T00:00:00.000Z'),
    documents_optional_flag: false,
    invoice_payment_currency_diff: null,
    is_property: false,
    optional_vat: false,
    owner_id: OWNER_ID,
    tax_category_id: null,
    type: 'BANK_DEPOSIT',
    updated_at: new Date('2025-06-10T00:00:00.000Z'),
    user_description: null,
  } as IGetChargesByIdsResult;
}

function injectorFor(lines: Line[]): Injector {
  const transactionsOf = (chargeId: string) =>
    lines
      .filter(line => line.chargeId === chargeId)
      .map(line =>
        buildTransaction({
          id: line.id,
          chargeId,
          ownerId: OWNER_ID,
          accountId: BANK_ACCOUNT_ID,
          businessId: DEPOSIT_BUSINESS_ID,
          amount: String(line.amount),
          currency: Currency.Ils,
          debitDate: line.date as TimelessDateString,
          description: line.description,
        }),
      );
  return makeInjector(
    new Map<unknown, unknown>([
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({
            defaultLocalCurrency: Currency.Ils,
            general: { taxCategories: { exchangeRateTaxCategoryId: 'tax-category-exchange-rates' } },
            financialAccounts: { internalWalletsIds: [] },
            bankDeposits: {
              bankDepositBusinessId: DEPOSIT_BUSINESS_ID,
              bankDepositInterestIncomeTaxCategoryId: INTEREST_INCOME_TAX_CATEGORY_ID,
              bankDepositWithholdingTaxCategoryId: null,
            },
          }),
        },
      ],
      [
        TransactionsProvider,
        { transactionsByChargeIDLoader: { load: async (id: string) => transactionsOf(id) } },
      ],
      [ChargesProvider, { getChargeByIdLoader: { load: async (id: string) => chargeOf(id) } }],
      [DocumentsProvider, { getDocumentsByChargeIdLoader: { load: async () => [] } }],
      [LedgerProvider, { getLedgerRecordsByChargesIdLoader: { load: async () => [] } }],
      [MiscExpensesProvider, { getExpensesByChargeIdLoader: { load: async () => [] } }],
      [ExchangeProvider, makeExchangeProvider([])],
      [
        TaxCategoriesProvider,
        {
          taxCategoryByBusinessIDsLoader: {
            load: async () => ({ id: INTEREST_INCOME_TAX_CATEGORY_ID }),
          },
          taxCategoryByFinancialAccountIdsAndCurrenciesLoader: {
            load: async () => ({ id: BANK_ACCOUNT_TAX_CATEGORY_ID }),
          },
        },
      ],
      [
        BankDepositChargesProvider,
        { getBankDepositByChargeIdLoader: { load: async () => ({ id: DEPOSIT_ID }) } },
      ],
      [
        DepositTimelineProvider,
        { depositTimelineLoader: { load: async () => timelineOf(lines) } },
      ],
      [FinancialEntitiesProvider, makeFinancialEntitiesProvider([DEPOSIT_BUSINESS_ID])],
      [SecurityBusinessesProvider, { getAllSecurityBusinessIds: async () => new Set<string>() }],
    ]),
  );
}

async function generate(lines: Line[]) {
  const result = expectGeneratedRecords(
    await generateLedgerRecordsForBankDeposit(
      chargeOf(CHARGE_ID) as never,
      { insertLedgerRecordsIfNotExists: false },
      { injector: injectorFor(lines) } as never,
      {} as never,
    ),
  );
  /** Debit − credit of an account over the charge's records, local currency */
  const balanceOf = (accountId: string) =>
    result.records.reduce((total, record) => {
      let next = total;
      if (record.debit_entity1 === accountId) next += Number(record.debit_local_amount1);
      if (record.credit_entity1 === accountId) next -= Number(record.credit_local_amount1);
      return next;
    }, 0);
  return { result, balanceOf };
}

describe('generateLedgerRecordsForBankDeposit: a charge with several movements', () => {
  it('books two deposits against the deposit, and nothing as interest', async () => {
    const { result, balanceOf } = await generate(scenarios.twoDeposits);
    expect(result.errors).toEqual([]);
    expect(balanceOf(DEPOSIT_BUSINESS_ID)).toBeCloseTo(8000, 6);
    expect(balanceOf(BANK_ACCOUNT_TAX_CATEGORY_ID)).toBeCloseTo(-8000, 6);
    expect(balanceOf(INTEREST_INCOME_TAX_CATEGORY_ID)).toBeCloseTo(0, 6);
  });

  it('books a deposit and two partial withdrawals against the deposit, and nothing as interest', async () => {
    const { result, balanceOf } = await generate(scenarios.depositAndTwoWithdrawals);
    expect(result.errors).toEqual([]);
    expect(balanceOf(DEPOSIT_BUSINESS_ID)).toBeCloseTo(5000, 6);
    expect(balanceOf(BANK_ACCOUNT_TAX_CATEGORY_ID)).toBeCloseTo(-5000, 6);
    expect(balanceOf(INTEREST_INCOME_TAX_CATEGORY_ID)).toBeCloseTo(0, 6);
  });

  it('books two withdrawals against the deposit, and only their interest lines as interest', async () => {
    const { result, balanceOf } = await generate(scenarios.twoWithdrawalsWithInterest);
    expect(result.errors).toEqual([]);
    expect(balanceOf(DEPOSIT_BUSINESS_ID)).toBeCloseTo(-5000, 6);
    expect(balanceOf(BANK_ACCOUNT_TAX_CATEGORY_ID)).toBeCloseTo(5001.3, 6);
    // interest income is a credit balance
    expect(balanceOf(INTEREST_INCOME_TAX_CATEGORY_ID)).toBeCloseTo(-1.3, 6);
  });
});
