import { describe, expect, it } from 'vitest';
import type { Injector } from 'graphql-modules';
import { Currency } from '../../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import {
  buildDepositTimeline,
  CAPITALIZED_INTEREST_ACTION,
  matchDepositTaxEvents,
  PAID_OUT_INTEREST_ACTION,
  type DepositMovement,
} from '../../../../bank-deposits/helpers/deposit-timeline.helper.js';
import { BankDepositChargesProvider } from '../../../../bank-deposits/providers/bank-deposit-charges.provider.js';
import { DepositTimelineProvider } from '../../../../bank-deposits/providers/deposit-timeline.provider.js';
import { ChargesProvider } from '../../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../../charges/types.js';
import { DocumentsProvider } from '../../../../documents/providers/documents.provider.js';
import { ExchangeProvider } from '../../../../exchange-rates/providers/exchange.provider.js';
import { SecurityBusinessesProvider } from '../../../../foreign-securities/providers/security-businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../../../financial-entities/providers/tax-categories.provider.js';
import { MiscExpensesProvider } from '../../../../misc-expenses/providers/misc-expenses.provider.js';
import { TransactionsProvider } from '../../../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByChargeIdsResult } from '../../../../transactions/types.js';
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
 * An ILS prime deposit: a top-up, two partial withdrawals, then closed. At every event the bank
 * realized interest on the whole deposit; the withdrawn share was paid out (the "Interest" lines),
 * the rest (16 in total) was capitalized silently — no transaction — which is exactly what the
 * final withdrawal over-draws by. With the bank's tax-collection rows the ledger books it per
 * event, and the deposit account nets to zero across the deposit.
 *
 * All IDs and figures are made up.
 */

const OWNER_ID = 'owner-business';
const DEPOSIT_ID = 'deposit-1';
const DEPOSIT_BUSINESS_ID = 'business-bank-deposit';
const BANK_ACCOUNT_ID = 'account-bank';
const INTEREST_BUSINESS_ID = 'business-bank-interest';
const INTEREST_INCOME_TAX_CATEGORY_ID = 'tax-category-deposit-interest-income';
const EXCHANGE_RATES_TAX_CATEGORY_ID = 'tax-category-exchange-rates';
const WITHHOLDING_TAX_CATEGORY_ID = 'tax-category-withholding';
const INTEREST_BUSINESS_TAX_CATEGORY_ID = 'tax-category-interest-business';

type Line = {
  id: string;
  chargeId: string;
  date: string;
  amount: number;
  isInterest?: boolean;
  /** The bank's reference: an interest line shares its withdrawal's. Defaults to the charge id */
  reference?: string;
};

const lines: Line[] = [
  { id: 't1', chargeId: 'c1', date: '2025-03-03', amount: -6000 },
  { id: 't2', chargeId: 'c2', date: '2025-03-10', amount: 20 },
  { id: 't2i', chargeId: 'c2', date: '2025-03-10', amount: 0.02, isInterest: true },
  { id: 't3', chargeId: 'c3', date: '2025-03-20', amount: -8000 },
  { id: 't4', chargeId: 'c4', date: '2025-03-24', amount: 25 },
  { id: 't5', chargeId: 'c5', date: '2025-03-27', amount: 13_971 },
  { id: 't5i', chargeId: 'c5', date: '2025-03-27', amount: 3, isInterest: true },
];

const taxRows = [
  ['2025-03-10', PAID_OUT_INTEREST_ACTION, 0.02, 0],
  ['2025-03-10', CAPITALIZED_INTEREST_ACTION, 5, 0],
  ['2025-03-20', CAPITALIZED_INTEREST_ACTION, 8, 0],
  ['2025-03-24', CAPITALIZED_INTEREST_ACTION, 3, 0],
  ['2025-03-27', PAID_OUT_INTEREST_ACTION, 3, 0],
] as const;

/** Same rows, but the bank withheld 0.47 tax on the 3 net interest paid out on 27/03 */
const taxRowsWithWithholding = taxRows.map(([date, action, amount, tax]) =>
  date === '2025-03-27' ? ([date, action, 3.47, 0.47] as const) : ([date, action, amount, tax] as const),
);

/*
 * A deposit whose second charge holds three events: a top-up and two withdrawals, each withdrawal
 * with the interest paid out with it. Nothing is capitalized, so the withdrawals take out exactly
 * what was put in.
 */
const multiEventLines: Line[] = [
  { id: 'm1', chargeId: 'mc1', date: '2025-05-01', amount: -10_000, reference: 'r1' },
  { id: 'm2', chargeId: 'mc2', date: '2025-05-05', amount: -2000, reference: 'r2' },
  { id: 'm3', chargeId: 'mc2', date: '2025-05-08', amount: 500, reference: 'r3' },
  { id: 'm3i', chargeId: 'mc2', date: '2025-05-08', amount: 0.5, isInterest: true, reference: 'r3' },
  { id: 'm4', chargeId: 'mc2', date: '2025-05-12', amount: 11_500, reference: 'r4' },
  { id: 'm4i', chargeId: 'mc2', date: '2025-05-12', amount: 4, isInterest: true, reference: 'r4' },
];

const multiEventTaxRows = [
  ['2025-05-08', PAID_OUT_INTEREST_ACTION, 0.5, 0],
  ['2025-05-12', PAID_OUT_INTEREST_ACTION, 4, 0],
] as const;

function transactionsOf(
  chargeId: string,
  source: Line[] = lines,
): IGetTransactionsByChargeIdsResult[] {
  return source
    .filter(line => line.chargeId === chargeId)
    .map(line =>
      buildTransaction({
        id: line.id,
        chargeId,
        ownerId: OWNER_ID,
        accountId: BANK_ACCOUNT_ID,
        businessId: line.isInterest ? INTEREST_BUSINESS_ID : DEPOSIT_BUSINESS_ID,
        amount: String(line.amount),
        currency: Currency.Ils,
        debitDate: line.date as TimelessDateString,
        reference: line.reference ?? `reference-${chargeId}`,
      }),
    );
}

function chargeOf(chargeId: string): IGetChargesByIdsResult {
  return {
    id: chargeId,
    accountant_status: 'PENDING',
    created_at: new Date('2025-03-28T00:00:00.000Z'),
    documents_optional_flag: false,
    invoice_payment_currency_diff: null,
    is_property: false,
    optional_vat: false,
    owner_id: OWNER_ID,
    tax_category_id: null,
    type: 'BANK_DEPOSIT',
    updated_at: new Date('2025-03-28T00:00:00.000Z'),
    user_description: null,
  } as IGetChargesByIdsResult;
}

function timeline(
  withBankRows: boolean,
  rows: ReadonlyArray<readonly [string, string, number, number]> = taxRows,
  source: Line[] = lines,
) {
  const movements: DepositMovement[] = source.map(line => ({
    id: line.id,
    chargeId: line.chargeId,
    date: line.date as TimelessDateString,
    amount: line.amount,
    rate: 1,
    isPrincipal: !line.isInterest,
  }));
  const bankFigures = withBankRows
    ? matchDepositTaxEvents(
        rows.map(([date, action, amount, tax]) => ({
          id: `${date}-${action}`,
          date: date as TimelessDateString,
          actionTypeDescription: action,
          taxEventAmount: amount,
          debitAmount: tax,
          crditAmount: 0,
        })),
        [{ depositId: DEPOSIT_ID, movements }],
      ).byDeposit.get(DEPOSIT_ID)
    : undefined;
  return {
    ...buildDepositTimeline({
      currency: Currency.Ils,
      localCurrency: Currency.Ils,
      movements,
      bankFigures,
      isClosed: true,
    }),
    depositId: DEPOSIT_ID,
    currency: Currency.Ils,
    unmatchedTaxEvents: [],
  };
}

type InjectorOptions = {
  withBankRows?: boolean;
  /** Tax category of the interest business (the visible interest lines' credit account) */
  interestTaxCategoryId?: string;
  withholdingTaxCategoryId?: string | null;
  loadTimeline?: () => Promise<ReturnType<typeof timeline>>;
  /** The deposit's bank transactions */
  source?: Line[];
};

function injectorFor({
  withBankRows = true,
  interestTaxCategoryId = INTEREST_INCOME_TAX_CATEGORY_ID,
  withholdingTaxCategoryId = null,
  loadTimeline = async () => timeline(withBankRows),
  source = lines,
}: InjectorOptions = {}): Injector {
  return makeInjector(
    new Map<unknown, unknown>([
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({
            defaultLocalCurrency: Currency.Ils,
            general: { taxCategories: { exchangeRateTaxCategoryId: EXCHANGE_RATES_TAX_CATEGORY_ID } },
            financialAccounts: { internalWalletsIds: [] },
            bankDeposits: {
              bankDepositBusinessId: DEPOSIT_BUSINESS_ID,
              bankDepositInterestIncomeTaxCategoryId: INTEREST_INCOME_TAX_CATEGORY_ID,
              bankDepositWithholdingTaxCategoryId: withholdingTaxCategoryId,
            },
          }),
        },
      ],
      [
        TransactionsProvider,
        { transactionsByChargeIDLoader: { load: async (id: string) => transactionsOf(id, source) } },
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
            load: async () => ({ id: interestTaxCategoryId }),
          },
          taxCategoryByFinancialAccountIdsAndCurrenciesLoader: {
            load: async () => ({ id: 'tax-category-bank-account' }),
          },
        },
      ],
      [
        BankDepositChargesProvider,
        { getBankDepositByChargeIdLoader: { load: async () => ({ id: DEPOSIT_ID }) } },
      ],
      [
        DepositTimelineProvider,
        { depositTimelineLoader: { load: loadTimeline } },
      ],
      [FinancialEntitiesProvider, makeFinancialEntitiesProvider([DEPOSIT_BUSINESS_ID])],
      [SecurityBusinessesProvider, { getAllSecurityBusinessIds: async () => new Set<string>() }],
    ]),
  );
}

async function generateRaw(chargeId: string, options: InjectorOptions = {}) {
  return generateLedgerRecordsForBankDeposit(
    chargeOf(chargeId) as never,
    { insertLedgerRecordsIfNotExists: false },
    { injector: injectorFor(options) } as never,
    {} as never,
  );
}

async function generate(chargeId: string, withBankRows = true) {
  return expectGeneratedRecords(await generateRaw(chargeId, { withBankRows }));
}

/** Debit − credit of the deposit account, local currency */
function depositAccountBalance(result: Awaited<ReturnType<typeof generate>>) {
  return result.records.reduce((sum, record) => {
    let next = sum;
    if (record.debit_entity1 === DEPOSIT_BUSINESS_ID) next += Number(record.debit_local_amount1);
    if (record.credit_entity1 === DEPOSIT_BUSINESS_ID) next -= Number(record.credit_local_amount1);
    return next;
  }, 0);
}

/** The gross-up of the tax withheld from paid-out interest (not the in-deposit `|tax` entry) */
function taxPaidOutRecord(result: Awaited<ReturnType<typeof generate>>) {
  const records = result.records.filter(
    r =>
      r.description === 'Bank deposit interest tax withheld' &&
      r.debit_entity1 === WITHHOLDING_TAX_CATEGORY_ID &&
      r.credit_entity1 !== DEPOSIT_BUSINESS_ID,
  );
  expect(records).toHaveLength(1);
  return records[0];
}

describe('generateLedgerRecordsForBankDeposit', () => {
  it('books the capitalized interest on the partial withdrawal', async () => {
    const result = await generate('c2');
    expect(result.errors).toEqual([]);
    const interest = result.records.find(r => r.description === 'Bank deposit capitalized interest');
    expect(interest?.debit_entity1).toBe(DEPOSIT_BUSINESS_ID);
    expect(interest?.credit_entity1).toBe(INTEREST_INCOME_TAX_CATEGORY_ID);
    expect(Number(interest?.debit_local_amount1)).toBeCloseTo(5, 6);
  });

  it.each([true, false])(
    'nets the deposit account to zero across the deposit (bank rows: %s)',
    async withBankRows => {
      let total = 0;
      for (const chargeId of ['c1', 'c2', 'c3', 'c4', 'c5']) {
        const result = await generate(chargeId, withBankRows);
        expect(result.errors.filter(e => !e.includes('inferred'))).toEqual([]);
        total += depositAccountBalance(result);
      }
      expect(total).toBeCloseTo(0, 6);
    },
  );

  it('credits the paid-out tax gross-up to the visible interest line account', async () => {
    const result = expectGeneratedRecords(
      await generateRaw('c5', {
        interestTaxCategoryId: INTEREST_BUSINESS_TAX_CATEGORY_ID,
        withholdingTaxCategoryId: WITHHOLDING_TAX_CATEGORY_ID,
        loadTimeline: async () => timeline(true, taxRowsWithWithholding),
      }),
    );
    expect(result.errors).toEqual([]);

    // the visible (net) interest line is credited to the interest business' tax category
    expect(
      result.records.filter(r => r.credit_entity1 === INTEREST_BUSINESS_TAX_CATEGORY_ID),
    ).toHaveLength(2);

    const taxPaidOut = taxPaidOutRecord(result);
    expect(taxPaidOut?.debit_entity1).toBe(WITHHOLDING_TAX_CATEGORY_ID);
    // the same account as the visible interest line, not the admin-context default
    expect(taxPaidOut?.credit_entity1).toBe(INTEREST_BUSINESS_TAX_CATEGORY_ID);
    expect(Number(taxPaidOut?.credit_local_amount1)).toBeCloseTo(0.47, 6);
  });

  it('falls back to the interest income tax category when the charge has no visible interest line', async () => {
    // the 0.47 tax is moved onto c4, which has no interest line
    const rows = taxRows.map(([date, action, amount, tax]) =>
      date === '2025-03-24'
        ? ([date, PAID_OUT_INTEREST_ACTION, 0.47, 0.47] as const)
        : ([date, action, amount, tax] as const),
    );
    const result = expectGeneratedRecords(
      await generateRaw('c4', {
        interestTaxCategoryId: INTEREST_BUSINESS_TAX_CATEGORY_ID,
        withholdingTaxCategoryId: WITHHOLDING_TAX_CATEGORY_ID,
        loadTimeline: async () => timeline(true, rows),
      }),
    );
    const taxPaidOut = taxPaidOutRecord(result);
    expect(taxPaidOut?.credit_entity1).toBe(INTEREST_INCOME_TAX_CATEGORY_ID);
    expect(Number(taxPaidOut?.credit_local_amount1)).toBeCloseTo(0.47, 6);
  });

  it('returns the charge records plus a ledger error when the deposit timeline fails', async () => {
    const result = await generateRaw('c2', {
      loadTimeline: async () => {
        throw new Error('missing exchange rate');
      },
    });
    expect(result).not.toHaveProperty('__typename', 'CommonError');
    const generated = expectGeneratedRecords(result);
    expect(generated.errors).toContain(
      'Failed to build bank deposit timeline: missing exchange rate',
    );
    // the bank movement and the visible interest line are still booked
    expect(generated.records).toHaveLength(2);
    expect(generated.records.some(r => r.credit_entity1 === INTEREST_INCOME_TAX_CATEGORY_ID)).toBe(
      true,
    );
  });
  it('books every principal movement of a charge that holds several deposit events', async () => {
    const options: InjectorOptions = {
      source: multiEventLines,
      loadTimeline: async () => timeline(true, multiEventTaxRows, multiEventLines),
    };
    const opening = expectGeneratedRecords(await generateRaw('mc1', options));
    const result = expectGeneratedRecords(await generateRaw('mc2', options));
    expect(result.errors).toEqual([]);

    // the top-up and both withdrawals go against the deposit, not only the largest of them
    const principal = result.records.filter(
      r => r.debit_entity1 === DEPOSIT_BUSINESS_ID || r.credit_entity1 === DEPOSIT_BUSINESS_ID,
    );
    expect(principal.map(r => Number(r.debit_local_amount1)).sort((a, b) => a - b)).toEqual([
      500, 2000, 11_500,
    ]);

    // only the two interest lines are income
    const income = result.records.filter(r => r.credit_entity1 === INTEREST_INCOME_TAX_CATEGORY_ID);
    expect(income.map(r => Number(r.credit_local_amount1)).sort((a, b) => a - b)).toEqual([0.5, 4]);
    expect(result.records).toHaveLength(5);

    expect(depositAccountBalance(opening) + depositAccountBalance(result)).toBeCloseTo(0, 6);
  });
});
