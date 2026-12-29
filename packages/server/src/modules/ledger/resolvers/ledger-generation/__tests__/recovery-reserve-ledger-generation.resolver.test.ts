import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { Currency } from '../../../../../shared/enums.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { validateLedgerRecordParams } from '../../../helpers/ledger-validation.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import { calculateRecoveryReserveAmount } from '../../../helpers/recovery-reserve.helper.js';
import { generateLedgerRecordsForRecoveryReserveExpenses } from '../financial-ledger-generation/recovery-reserve-ledger-generation.resolver.js';

/*
 * The year-end recovery reserve charge, with the real generator: only the reserve's amount, the
 * misc expenses and the storage are stubbed. All IDs and amounts are made up.
 */

vi.mock('../../../helpers/recovery-reserve.helper.js', () => ({
  calculateRecoveryReserveAmount: vi.fn(),
}));

vi.mock('../../../helpers/ledgrer-storage.helper.js', () => ({
  storeInitialGeneratedRecords: vi.fn(),
}));

vi.mock('../../../helpers/misc-expenses-ledger.helper.js', () => ({
  generateMiscExpensesLedger: vi.fn(),
}));

const RESERVE = 'recovery-reserve-tax-category-id';
const EXPENSE = 'recovery-expenses-tax-category-id';

function makeInjector(): Injector {
  return {
    get: <T>(token: unknown): T => {
      if (token === AdminContextProvider) {
        return {
          getVerifiedAdminContext: vi.fn().mockResolvedValue({
            defaultLocalCurrency: Currency.Ils,
            salaries: {
              recoveryReserveTaxCategoryId: RESERVE,
              recoveryReserveExpensesTaxCategoryId: EXPENSE,
            },
          }),
        } as T;
      }
      throw new Error(`Unexpected provider token: ${String(token)}`);
    },
  } as unknown as Injector;
}

async function generate(recoveryReserveAmount: number, store = false) {
  vi.mocked(calculateRecoveryReserveAmount).mockResolvedValue({ recoveryReserveAmount } as never);
  const result = await generateLedgerRecordsForRecoveryReserveExpenses(
    { id: 'charge-1', owner_id: 'owner-1', user_description: 'Recovery reserve 2025' } as never,
    { insertLedgerRecordsIfNotExists: store },
    { injector: makeInjector() } as never,
    {} as never,
  );
  if (!result || 'message' in result) {
    throw new Error(`Expected GeneratedLedgerRecords result, got ${JSON.stringify(result)}`);
  }
  return result;
}

describe('generateLedgerRecordsForRecoveryReserveExpenses', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(generateMiscExpensesLedger).mockResolvedValue([]);
    vi.mocked(storeInitialGeneratedRecords).mockResolvedValue(undefined);
  });

  it('books an increase as Dr expense / Cr reserve', async () => {
    const { records, errors } = await generate(1200);

    expect(calculateRecoveryReserveAmount).toHaveBeenCalledWith(expect.anything(), 2025);
    expect(errors).toEqual([]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      credit_entity1: RESERVE,
      debit_entity1: EXPENSE,
      credit_local_amount1: '1200',
      debit_local_amount1: '1200',
    });
  });

  it('books a decrease as Dr reserve / Cr expense', async () => {
    const { records } = await generate(-300);

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ credit_entity1: EXPENSE, debit_entity1: RESERVE });
  });

  it.each([0, 0.004, -0.004])(
    'generates an empty ledger, and stores none, when the reserve to book is %s',
    async amount => {
      const { records, errors } = await generate(amount, true);

      expect(records).toEqual([]);
      expect(errors).toEqual([]);
      // what is stored is what is generated, so a later comparison finds them equal
      expect(storeInitialGeneratedRecords).toHaveBeenCalledWith('charge-1', [], expect.anything());
    },
  );

  it('would not be stored with a record of zero: the ledger refuses an entity without an amount', () => {
    expect(() =>
      validateLedgerRecordParams(
        {
          creditEntity1: RESERVE,
          debitEntity1: EXPENSE,
          creditLocalAmount1: 0,
          debitLocalAmount1: 0,
          invoiceDate: '2025-12-31',
          valueDate: '2025-12-31',
          currency: Currency.Ils,
        } as never,
        Currency.Ils,
      ),
    ).toThrow('Ledger record financial entity must have an amount');
  });
});
