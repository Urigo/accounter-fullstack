import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogWriter } from '../../../../observability/log.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import {
  ExchangeRateNotAvailableError,
  UnsupportedCurrencyError,
} from '../../../exchange-rates/helpers/exchange.helper.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { generateLedgerRecordsForFinancialCharge } from '../../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import type { YearEndFinancialChargeSlotProto } from '../../helpers/year-end-charge-slot.helper.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import type { FinancialChargesGenerationResultProto, IGetChargesByIdsResult } from '../../types.js';
import { financialChargesResolvers } from '../financial-charges.resolver.js';

/**
 * A year-end slot's status comes from its charge's ledger, not from the charge existing: the stored
 * records against a fresh generation. Only the financial ledger generator and the database are
 * replaced here; the comparison and the reconciliation with the ledger lock are the real ones.
 */

vi.mock(
  '../../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js',
  () => ({ generateLedgerRecordsForFinancialCharge: vi.fn() }),
);

const OWNER_ID = 'b0000000-0000-4000-8000-000000000001';
const OTHER_OWNER_ID = 'b0000000-0000-4000-8000-000000000002';
const CHARGE_ID = 'd0000000-0000-4000-8000-000000000001';
const EXPENSE_ACCOUNT = 'c0000000-0000-4000-8000-000000000011';
const RESERVE_ACCOUNT = 'c0000000-0000-4000-8000-000000000012';
const FAIR_VALUE_CATEGORY = 'c0000000-0000-4000-8000-000000000008';
const info = {} as GraphQLResolveInfo;

type LedgerRecord = IGetLedgerRecordsByChargesIdsResult;

function record(amount: number, overrides: Partial<LedgerRecord> = {}): LedgerRecord {
  return {
    id: `e0000000-0000-4000-8000-${String(amount).padStart(12, '0')}`,
    charge_id: CHARGE_ID,
    owner_id: OWNER_ID,
    credit_entity1: RESERVE_ACCOUNT,
    credit_entity2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    currency: 'ILS',
    debit_entity1: EXPENSE_ACCOUNT,
    debit_entity2: null,
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    description: 'Vacation reserve for 2024',
    invoice_date: '2024-12-31',
    reference1: null,
    value_date: '2024-12-31',
    locked: false,
    ...overrides,
  } as unknown as LedgerRecord;
}

const charge = {
  id: CHARGE_ID,
  owner_id: OWNER_ID,
  type: 'FINANCIAL',
  user_description: 'Vacation reserves charge for 2024',
} as unknown as IGetChargesByIdsResult;

let stored: LedgerRecord[];
let ledgerLock: string | null;
let registry: { charge_id: string; kind: string; period: string }[];
let adminContext: AdminContext;

function context(): GraphQLModules.Context {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => adminContext,
        adminContextByOwnerIdLoader: {
          load: async (ownerId: string) =>
            ownerId === OWNER_ID ? adminContext : { ...adminContext, ownerId, ledgerLock: null },
        },
      },
    ],
    [LedgerProvider, { getLedgerRecordsByChargesIdLoader: { load: async () => stored } }],
    [TransactionsProvider, { transactionsByChargeIDLoader: { load: async () => [] } }],
    [DocumentsProvider, { getDocumentsByChargeIdLoader: { load: async () => [] } }],
    [
      ChargesProvider,
      {
        yearEndFinancialChargeByChargeIdLoader: {
          load: async (id: string) => registry.find(row => row.charge_id === id),
        },
      },
    ],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) } } as never;
}

/** What generating the charge's ledger answers now */
function generates(records: LedgerRecord[], errors: string[] = []) {
  vi.mocked(generateLedgerRecordsForFinancialCharge).mockResolvedValue({
    records,
    charge,
    balance: { isBalanced: true, unbalancedEntities: [], balanceSum: 0, financialEntities: [] },
    errors,
  } as never);
}

function generationFails(message: string) {
  vi.mocked(generateLedgerRecordsForFinancialCharge).mockResolvedValue({
    __typename: 'CommonError',
    message,
  } as never);
}

type SlotField<T> = (
  slot: YearEndFinancialChargeSlotProto,
  args: object,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
) => Promise<T> | T;
const slotResolvers = financialChargesResolvers.YearEndFinancialChargeSlot as unknown as {
  id: SlotField<string>;
  kind: SlotField<string>;
  status: SlotField<string>;
  locked: SlotField<boolean>;
  failureReasons: SlotField<string[]>;
  generatedWithErrors: SlotField<boolean>;
  differsByRoundingOnly: SlotField<boolean>;
  surplusRecordsCount: SlotField<number>;
  missingRecordsCount: SlotField<number>;
};

function slot(overrides: Partial<YearEndFinancialChargeSlotProto> = {}) {
  return {
    ownerId: OWNER_ID,
    kind: 'vacationReserve',
    period: '2024-12-31',
    charge,
    required: false,
    ledgerLock,
    ...overrides,
  } as YearEndFinancialChargeSlotProto;
}

/** The slot as a client reads it: every field of one slot object */
async function read(overrides: Partial<YearEndFinancialChargeSlotProto> = {}) {
  const parent = slot(overrides);
  const ctx = context();
  return {
    status: await slotResolvers.status(parent, {}, ctx, info),
    locked: await slotResolvers.locked(parent, {}, ctx, info),
    failureReasons: await slotResolvers.failureReasons(parent, {}, ctx, info),
    generatedWithErrors: await slotResolvers.generatedWithErrors(parent, {}, ctx, info),
    surplusRecordsCount: await slotResolvers.surplusRecordsCount(parent, {}, ctx, info),
    missingRecordsCount: await slotResolvers.missingRecordsCount(parent, {}, ctx, info),
  };
}

describe('year-end financial charge slots', () => {
  let logged: string[];

  beforeEach(() => {
    stored = [];
    ledgerLock = null;
    registry = [];
    adminContext = {
      ownerId: OWNER_ID,
      ledgerLock: undefined,
      foreignSecurities: { taxCategories: {} },
    } as unknown as AdminContext;
    logged = [];
    setLogWriter(line => {
      logged.push(line);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    setLogWriter();
    vi.restoreAllMocks();
    vi.mocked(generateLedgerRecordsForFinancialCharge).mockReset();
  });

  it('is MISSING without a charge, and generates nothing', async () => {
    expect(await read({ charge: null })).toEqual({
      status: 'MISSING',
      locked: false,
      failureReasons: [],
      generatedWithErrors: false,
      surplusRecordsCount: 0,
      missingRecordsCount: 0,
    });
    expect(generateLedgerRecordsForFinancialCharge).not.toHaveBeenCalled();
  });

  it('is DONE when the stored ledger is what a generation produces', async () => {
    stored = [record(1200)];
    generates([record(1200, { id: 'generated' })]);

    expect(await read()).toMatchObject({ status: 'DONE', locked: false, failureReasons: [] });
  });

  it('is DONE for a charge with nothing to book and an empty ledger', async () => {
    generates([]);

    expect((await read()).status).toBe('DONE');
  });

  it('generates the ledger once for all the fields of a slot, and stores nothing', async () => {
    stored = [record(1200)];
    generates([record(1500)]);

    await read();

    expect(generateLedgerRecordsForFinancialCharge).toHaveBeenCalledTimes(1);
    expect(vi.mocked(generateLedgerRecordsForFinancialCharge).mock.calls[0]?.[1]).toEqual({
      insertLedgerRecordsIfNotExists: false,
    });
  });

  it('is STALE when the data changed after the ledger was stored', async () => {
    stored = [record(1200)];
    generates([record(1500)]);

    expect(await read()).toEqual({
      status: 'STALE',
      locked: false,
      failureReasons: [],
      generatedWithErrors: false,
      surplusRecordsCount: 1,
      missingRecordsCount: 1,
    });
  });

  it('is STALE for an open charge that differs by rounding only: it is simply regenerated', async () => {
    stored = [record(1200.49)];
    generates([record(1200)]);

    const parent = slot();
    const ctx = context();
    expect(await slotResolvers.status(parent, {}, ctx, info)).toBe('STALE');
    expect(await slotResolvers.differsByRoundingOnly(parent, {}, ctx, info)).toBe(false);
  });

  it('is STALE when the charge exists but its ledger was never stored', async () => {
    generates([record(1200)]);

    expect(await read()).toMatchObject({
      status: 'STALE',
      surplusRecordsCount: 0,
      missingRecordsCount: 1,
    });
  });

  it('is FAILED with the reason the generator gives', async () => {
    generationFails('Vacation reserves expenses tax category is not set');

    expect(await read()).toMatchObject({
      status: 'FAILED',
      failureReasons: ['Vacation reserves expenses tax category is not set'],
    });
  });

  it('is FAILED with the reason of an error written for the user', async () => {
    generationFails(
      // as the generators wrap what they catch
      `Failed to generate ledger records for charge ID="${CHARGE_ID}"\n${new GraphQLError('No recovery day value for year 2024')}`,
    );

    expect((await read()).failureReasons).toEqual(['No recovery day value for year 2024']);
  });

  it('is FAILED, as generated with errors, when a generation produces a ledger and reports errors', async () => {
    generates([record(1200)], ['Business "Orchard Supplies" is missing a tax category']);

    expect(await read()).toMatchObject({
      status: 'FAILED',
      generatedWithErrors: true,
      failureReasons: ['Business "Orchard Supplies" is missing a tax category'],
    });
  });

  it('stays FAILED, as generated with errors, once that ledger is stored: it is incomplete', async () => {
    stored = [record(1200)];
    generates([record(1200)], ['Business "Orchard Supplies" is missing a tax category']);

    expect(await read()).toMatchObject({ status: 'FAILED', generatedWithErrors: true });
  });

  it('is not generated with errors when nothing was generated', async () => {
    generationFails('Vacation reserves expenses tax category is not set');

    expect((await read()).generatedWithErrors).toBe(false);
  });

  it.each([
    new ExchangeRateNotAvailableError('No exchange rates are stored on or before 2024-12-31'),
    new UnsupportedCurrencyError('New account currency XAU'),
  ])('passes on a missing exchange rate, which the user can act on: %s', async error => {
    generationFails(`Failed to generate ledger records for charge ID="${CHARGE_ID}"\n${error}`);

    expect((await read()).failureReasons).toEqual([error.message]);
  });

  it('is FAILED when the generated ledger does not balance', async () => {
    vi.mocked(generateLedgerRecordsForFinancialCharge).mockResolvedValue({
      records: [record(1200)],
      charge,
      balance: { isBalanced: false, unbalancedEntities: [], balanceSum: 5, financialEntities: [] },
      errors: [],
    } as never);

    expect((await read()).failureReasons).toEqual(['The generated ledger does not balance']);
  });

  it.each([
    ['the database', Object.assign(new Error('column "vacation_days" of relation "salaries" does not exist'), { name: 'error' })],
    ['the code', new TypeError("Cannot read properties of undefined (reading 'vacation_days')")],
    ['a plain Error', new Error('vacation_days lookup failed')],
  ])('does not show an error of %s: it says the failure was unexpected and logs the detail', async (_, error) => {
    generationFails(`Failed to generate ledger records for charge ID="${CHARGE_ID}"\n${error}`);

    const result = await read();

    expect(result.status).toBe('FAILED');
    expect(result.failureReasons).toEqual([
      'The ledger could not be generated because of an unexpected error',
    ]);
    const line = logged.find(entry => entry.includes('year-end-charge-ledger-generation-failed'));
    expect(line).toContain('vacation_days');
    expect(line).toContain(CHARGE_ID);
  });

  it('is NOT_CHECKED for a charge of another business than the request works in', async () => {
    generates([record(1200)]);

    const result = await read({
      ownerId: OTHER_OWNER_ID,
      charge: { ...charge, owner_id: OTHER_OWNER_ID },
    });

    expect(result.status).toBe('NOT_CHECKED');
    expect(generateLedgerRecordsForFinancialCharge).not.toHaveBeenCalled();
  });

  describe('under the ledger lock', () => {
    beforeEach(() => {
      ledgerLock = '2024-12-31';
      adminContext = { ...adminContext, ledgerLock: '2024-12-31' } as AdminContext;
    });

    it('is DONE and locked when the frozen ledger is still what a generation produces', async () => {
      stored = [record(1200, { locked: true })];
      generates([record(1200)]);

      expect(await read()).toMatchObject({ status: 'DONE', locked: true });
    });

    it('is STALE and locked when the frozen ledger differs: a regeneration would post a reversal and the new record', async () => {
      stored = [record(1200, { locked: true })];
      generates([record(1500)]);

      expect(await read()).toEqual({
        status: 'STALE',
        locked: true,
        failureReasons: [],
        generatedWithErrors: false,
        // the frozen record stays; the reversal and the new record would be added after the lock
        surplusRecordsCount: 0,
        missingRecordsCount: 2,
      });
    });

    const roundingOnly = async () => {
      const parent = slot();
      const ctx = context();
      return {
        status: await slotResolvers.status(parent, {}, ctx, info),
        differsByRoundingOnly: await slotResolvers.differsByRoundingOnly(parent, {}, ctx, info),
      };
    };

    it('is DONE, with a note, when the frozen ledger differs by less than one shekel an account', async () => {
      // stored with agorot, before the calculation moved to whole shekels
      stored = [record(1200.49, { locked: true })];
      generates([record(1200)]);

      expect(await roundingOnly()).toEqual({ status: 'DONE', differsByRoundingOnly: true });
      expect(await read()).toMatchObject({ surplusRecordsCount: 0, missingRecordsCount: 0 });
    });

    it('is DONE by rounding when several records each move their account by agorot', async () => {
      stored = [
        record(400.33, { locked: true, id: 'stored-1' }),
        record(800.33, { locked: true, id: 'stored-2' }),
      ];
      generates([record(400), record(800)]);

      expect(await roundingOnly()).toEqual({ status: 'DONE', differsByRoundingOnly: true });
    });

    it('is STALE when an account differs by a whole shekel', async () => {
      stored = [record(1201, { locked: true })];
      generates([record(1200)]);

      expect(await roundingOnly()).toEqual({ status: 'STALE', differsByRoundingOnly: false });
    });

    it('is STALE when agorot add up to a shekel on one account', async () => {
      stored = [
        record(400.5, { locked: true, id: 'stored-1' }),
        record(800.5, { locked: true, id: 'stored-2' }),
      ];
      generates([record(400), record(800)]);

      expect((await roundingOnly()).status).toBe('STALE');
    });

    it('is STALE when the same amount moved to another account', async () => {
      stored = [record(1200, { locked: true })];
      generates([record(1200, { debit_entity1: FAIR_VALUE_CATEGORY })]);

      expect((await roundingOnly()).status).toBe('STALE');
    });

    it('is MISSING and locked for an empty slot of a locked year', async () => {
      expect(await read({ charge: null })).toMatchObject({ status: 'MISSING', locked: true });
    });

    it('is locked by its period when the charge has no ledger yet', async () => {
      generates([record(1200)]);

      expect(await read()).toMatchObject({ status: 'STALE', locked: true });
    });

    it('is not locked for a later year', async () => {
      const later = { invoice_date: '2025-12-31', value_date: '2025-12-31' } as never;
      stored = [record(1200, later)];
      generates([record(1200, later)]);

      expect(await read({ period: '2025-12-31' as never })).toMatchObject({
        status: 'DONE',
        locked: false,
      });
    });
  });

  describe('FinancialChargesGenerationResult.slots', () => {
    const slots = (
      financialChargesResolvers.FinancialChargesGenerationResult as unknown as {
        slots: (
          parent: FinancialChargesGenerationResultProto,
          args: { kinds?: string[] | null },
        ) => YearEndFinancialChargeSlotProto[];
      }
    ).slots;

    function result(context: AdminContext): FinancialChargesGenerationResultProto {
      return {
        id: '2024-12-31-financial-charges',
        ownerId: OWNER_ID,
        adminContext: context,
        year: 2024,
        date: '2024-12-31',
        vacationReserveCharge: charge,
        securitiesFairValueChargeRequired: false,
        unassignedCharges: [],
      } as FinancialChargesGenerationResultProto;
    }

    it('lists every kind once, with its charge, period and whether the year needs it', async () => {
      const all = slots(result(adminContext), {});

      expect(
        all.map(entry => [entry.kind, entry.period, entry.required, entry.charge?.id ?? null]),
      ).toEqual([
        ['revaluation', '2024-12-31', true, null],
        ['bankDepositsRevaluation', '2024-12-31', false, null],
        ['taxExpenses', '2024-12-31', true, null],
        ['depreciation', '2024-12-31', false, null],
        ['recoveryReserve', '2024-12-31', false, null],
        ['vacationReserve', '2024-12-31', false, CHARGE_ID],
        ['securitiesFairValue', '2024-12-31', false, null],
      ]);
      expect(await slotResolvers.kind(all[5]!, {}, context(), info)).toBe('VACATION_RESERVE');
      expect(new Set(all.map(entry => slotResolvers.id(entry, {}, context(), info))).size).toBe(7);
    });

    it('needs the securities fair value charge once its tax category is set', () => {
      const withSecurities = {
        ...adminContext,
        foreignSecurities: {
          taxCategories: { FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: FAIR_VALUE_CATEGORY },
        },
      } as unknown as AdminContext;

      const [securities] = slots(result(withSecurities), { kinds: ['SECURITIES_FAIR_VALUE'] });

      expect(securities).toMatchObject({ kind: 'securitiesFairValue', required: true });
    });

    it('returns only the kinds asked for', () => {
      expect(
        slots(result(adminContext), { kinds: ['TAX_EXPENSES', 'REVALUATION'] }).map(
          entry => entry.kind,
        ),
      ).toEqual(['revaluation', 'taxExpenses']);
    });
  });

  describe('FinancialCharge.yearEndSlot', () => {
    const yearEndSlot = (
      financialChargesResolvers.FinancialCharge as unknown as {
        yearEndSlot: (
          parent: IGetChargesByIdsResult,
          args: object,
          context: GraphQLModules.Context,
        ) => Promise<YearEndFinancialChargeSlotProto | null>;
      }
    ).yearEndSlot;

    it('is the slot the charge fills, so a generate mutation can say its ledger failed', async () => {
      registry = [{ charge_id: CHARGE_ID, kind: 'VACATION_RESERVE', period: '2024-12-31' }];
      generationFails('Vacation reserves expenses tax category is not set');
      const ctx = context();

      const filled = await yearEndSlot(charge, {}, ctx);

      expect(filled).toMatchObject({ kind: 'vacationReserve', period: '2024-12-31', charge });
      expect(await slotResolvers.status(filled!, {}, ctx, info)).toBe('FAILED');
      expect(await slotResolvers.failureReasons(filled!, {}, ctx, info)).toEqual([
        'Vacation reserves expenses tax category is not set',
      ]);
    });

    it('is null for a financial charge that fills no slot', async () => {
      expect(await yearEndSlot(charge, {}, context())).toBeNull();
    });
  });
});
