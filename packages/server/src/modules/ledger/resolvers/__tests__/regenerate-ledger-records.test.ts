import type { GraphQLResolveInfo } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogWriter } from '../../../../observability/log.js';
import { LedgerLockError } from '../../../../shared/errors.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { generateChargeLedger } from '../../helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../types.js';
import { ledgerResolvers } from '../ledger.resolver.js';

vi.mock('../../helpers/ledger-by-charge-type.helper.js', () => ({
  generateChargeLedger: vi.fn(),
  ledgerGenerationByCharge: vi.fn(),
}));
vi.mock('../../../accountant-approval/helpers/degrade-charges.helper.js', () => ({
  degradeChargesAccountantApproval: vi.fn(async () => new Map()),
}));

/**
 * `regenerateLedgerRecords` stores what changed in one transaction. A failure there is answered as a
 * `CommonError` for that charge. A GraphQLError (a record locked by the ledger lock) keeps its
 * message; any other failure is logged on the server and answered with a generic message, so a
 * database error's details (constraint and column names) do not reach the client or an agent.
 */

type Regenerate = (
  parent: unknown,
  args: { chargeIds: string[] },
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
) => Promise<Array<{ __typename?: string; message?: string }>>;

const regenerate = (ledgerResolvers.Mutation as unknown as { regenerateLedgerRecords: Regenerate })
  .regenerateLedgerRecords;

const chargeId = '00000000-0000-4000-8000-0000000000c3';
const ownerId = '00000000-0000-4000-8000-0000000000b1';
const info = {} as GraphQLResolveInfo;

const generatedRecord = {
  id: '00000000-0000-4000-8000-0000000000e1',
  charge_id: chargeId,
  owner_id: ownerId,
  credit_entity1: '00000000-0000-4000-8000-0000000000f1',
  credit_entity2: null,
  credit_foreign_amount1: null,
  credit_foreign_amount2: null,
  credit_local_amount1: '100',
  credit_local_amount2: null,
  currency: 'ILS',
  debit_entity1: '00000000-0000-4000-8000-0000000000f2',
  debit_entity2: null,
  debit_foreign_amount1: null,
  debit_foreign_amount2: null,
  debit_local_amount1: '100',
  debit_local_amount2: null,
  description: null,
  invoice_date: '2024-03-10',
  reference1: null,
  value_date: '2024-03-10',
} as unknown as IGetLedgerRecordsByChargesIdsResult;

const BALANCED = {
  isBalanced: true,
  unbalancedEntities: [],
  balanceSum: 0,
  financialEntities: [],
};

function contextWith(ledgerProvider: Partial<LedgerProvider>, ledgerLock: string | null = null) {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({ ownerId, ledgerLock }),
        // the lock date the write's transaction reads
        getLedgerLockForWrite: async () => ledgerLock,
      },
    ],
    [ChargesProvider, { getChargeByIdLoader: { load: async () => ({ id: chargeId }) } }],
    [TenantAwareDBClient, { transaction: (fn: (client: unknown) => unknown) => fn({}) }],
    [
      LedgerProvider,
      // after a write the resolver answers with the charge's records as stored then
      { getLedgerRecordsByChargesIdLoader: { load: async () => [] }, ...ledgerProvider },
    ],
  ]);
  return {
    injector: { get: (token: unknown) => providers.get(token) },
  } as unknown as GraphQLModules.ModuleContext;
}

describe('regenerateLedgerRecords', () => {
  let logged: string[];

  beforeEach(() => {
    logged = [];
    setLogWriter(line => {
      logged.push(line);
    });
    vi.mocked(generateChargeLedger).mockResolvedValue({
      records: [generatedRecord],
      charge: { id: chargeId },
      balance: BALANCED,
      errors: [],
    } as never);
  });

  afterEach(() => {
    setLogWriter();
  });

  it('generates the ledger as one that is going to be stored', async () => {
    const context = contextWith({
      lockChargeLedger: async () => [],
      deleteLedgerRecordsOnClient: async () => {},
      insertLedgerRecords: vi.fn(),
      clearCache: () => {},
    });

    await regenerate({}, { chargeIds: [chargeId] }, context, info);

    // The resolver stores the records itself, so nothing else tells the generator that it is not
    // read only: a salary charge gets its month's payroll by it.
    expect(generateChargeLedger).toHaveBeenLastCalledWith(
      { id: chargeId },
      { insertLedgerRecordsIfNotExists: false, storedByCaller: true },
      context,
      info,
    );
  });

  it('logs a storage failure and answers with a generic message', async () => {
    const databaseError = Object.assign(
      new Error(
        'insert or update on table "ledger_records" violates foreign key constraint "ledger_records_debit_entity1_fkey"',
      ),
      { code: '23503' },
    );
    const context = contextWith({
      lockChargeLedger: async () => [],
      deleteLedgerRecordsOnClient: async () => {},
      insertLedgerRecords: vi.fn(async () => {
        throw databaseError;
      }),
    });

    const [result] = await regenerate({}, { chargeIds: [chargeId] }, context, info);

    expect(result?.__typename).toBe('CommonError');
    expect(result?.message).toContain(`Failed to update ledger records for charge ID="${chargeId}"`);
    expect(result?.message).not.toContain('ledger_records_debit_entity1_fkey');
    const line = logged.find(entry => entry.includes('Failed to store regenerated ledger records'));
    expect(line).toBeDefined();
    expect(line).toContain(chargeId);
    expect(line).toContain('ledger_records_debit_entity1_fkey');
  });

  it('answers a GraphQLError with its own message, as the caller is meant to see it', async () => {
    const context = contextWith({
      lockChargeLedger: async () => [],
      deleteLedgerRecordsOnClient: async () => {
        throw new LedgerLockError();
      },
      insertLedgerRecords: vi.fn(),
    });

    const [result] = await regenerate({}, { chargeIds: [chargeId] }, context, info);

    expect(result?.__typename).toBe('CommonError');
    expect(result?.message).toContain('Cannot adjust locked ledger records');
    expect(logged.some(entry => entry.includes('Failed to store regenerated ledger records'))).toBe(
      false,
    );
  });

  it('keeps frozen records and posts the change after the lock date', async () => {
    // The stored record is locked; the generation now books 150 instead of 100.
    const frozen = { ...generatedRecord, locked: true };
    vi.mocked(generateChargeLedger).mockResolvedValue({
      records: [{ ...generatedRecord, credit_local_amount1: '150', debit_local_amount1: '150' }],
      charge: { id: chargeId },
      balance: BALANCED,
      errors: [],
    } as never);
    const deleteLedgerRecordsOnClient = vi.fn(async () => {});
    const insertLedgerRecords = vi.fn(async () => []);
    const context = contextWith(
      {
        lockChargeLedger: async () => [frozen],
        deleteLedgerRecordsOnClient,
        insertLedgerRecords,
        clearCache: () => {},
      },
      '2024-12-31',
    );

    const [result] = await regenerate({}, { chargeIds: [chargeId] }, context, info);

    expect(result?.__typename).toBeUndefined();
    expect(deleteLedgerRecordsOnClient).toHaveBeenCalledWith([], expect.anything());
    const inserted = (
      insertLedgerRecords.mock.calls as unknown as [
        { ledgerRecords: Record<string, unknown>[] },
      ][]
    )[0][0].ledgerRecords;
    expect(inserted).toHaveLength(2);
    // the reversal of the frozen record, then the corrected record, both on the first open day
    expect(inserted[0]).toMatchObject({
      invoiceDate: '2025-01-01',
      valueDate: '2025-01-01',
      debitEntity1: generatedRecord.credit_entity1,
      creditEntity1: generatedRecord.debit_entity1,
      debitLocalAmount1: 100,
    });
    expect(inserted[1]).toMatchObject({
      invoiceDate: '2025-01-01',
      valueDate: '2025-01-01',
      debitEntity1: generatedRecord.debit_entity1,
      debitLocalAmount1: 150,
    });
  });

  // #5103: a tax expense booked before a loss year stopped having one, for example
  it('removes a stored record the generation no longer produces', async () => {
    const stale = { ...generatedRecord, id: '00000000-0000-4000-8000-0000000000e2' };
    vi.mocked(generateChargeLedger).mockResolvedValue({
      records: [],
      charge: { id: chargeId },
      balance: BALANCED,
      errors: [],
    } as never);
    const deleteLedgerRecordsOnClient = vi.fn(async () => {});
    const insertLedgerRecords = vi.fn(async () => []);
    const context = contextWith({
      lockChargeLedger: async () => [stale],
      deleteLedgerRecordsOnClient,
      insertLedgerRecords,
      clearCache: () => {},
    });

    const [result] = await regenerate({}, { chargeIds: [chargeId] }, context, info);

    expect(result?.__typename).toBeUndefined();
    expect(deleteLedgerRecordsOnClient).toHaveBeenCalledWith([stale], expect.anything());
    expect(insertLedgerRecords).toHaveBeenCalledWith({ ledgerRecords: [] }, expect.anything());
  });

  // The changed records carry the id of the stored record each replaced, which is deleted, or an
  // all-zero id. A client that updates records by id from the result needs the ones now stored.
  it("answers with the charge's records as stored after the write, not the changed ones", async () => {
    const replaced = { ...generatedRecord, id: '00000000-0000-4000-8000-0000000000e2' };
    vi.mocked(generateChargeLedger).mockResolvedValue({
      records: [{ ...generatedRecord, credit_local_amount1: '150', debit_local_amount1: '150' }],
      charge: { id: chargeId },
      balance: BALANCED,
      errors: [],
    } as never);
    let stored: IGetLedgerRecordsByChargesIdsResult[] = [replaced];
    const older = { ...generatedRecord, id: '00000000-0000-4000-8000-0000000000e3' };
    const newer = {
      ...generatedRecord,
      id: '00000000-0000-4000-8000-0000000000e4',
      invoice_date: '2024-04-01',
    } as unknown as IGetLedgerRecordsByChargesIdsResult;
    const context = contextWith({
      lockChargeLedger: async () => stored,
      deleteLedgerRecordsOnClient: async () => {},
      insertLedgerRecords: vi.fn(async () => {
        stored = [older, newer];
        return [];
      }),
      clearCache: () => {},
      getLedgerRecordsByChargesIdLoader: {
        load: async () => [...stored],
      } as unknown as LedgerProvider['getLedgerRecordsByChargesIdLoader'],
    });

    const [result] = (await regenerate({}, { chargeIds: [chargeId] }, context, info)) as Array<{
      records: IGetLedgerRecordsByChargesIdsResult[];
    }>;

    // newest first, as Charge.ledger lists them
    expect(result.records.map(({ id }) => id)).toEqual([newer.id, older.id]);
    expect(result.records.map(({ id }) => id)).not.toContain(replaced.id);
  });

  it('changes nothing when the generation still produces the frozen records', async () => {
    const insertLedgerRecords = vi.fn(async () => []);
    const context = contextWith(
      {
        lockChargeLedger: async () => [{ ...generatedRecord, locked: true }],
        deleteLedgerRecordsOnClient: vi.fn(async () => {}),
        insertLedgerRecords,
      },
      '2024-12-31',
    );

    const [result] = await regenerate({}, { chargeIds: [chargeId] }, context, info);

    expect(result?.__typename).toBeUndefined();
    expect(insertLedgerRecords).not.toHaveBeenCalled();
  });

  describe('with salary charges in the batch', () => {
    interface BatchCharge {
      type: 'COMMON' | 'PAYROLL';
      paidOn: string;
      hasSalaryRecords?: boolean;
    }

    /** Regenerates `charges` in one call. `events` tells when the generation of each ran. */
    async function regenerateBatch(charges: Record<string, BatchCharge | Error>) {
      const events: string[] = [];
      vi.mocked(generateChargeLedger).mockImplementation(async charge => {
        events.push(`start ${charge.id}`);
        await new Promise(resolve => setTimeout(resolve, 1));
        events.push(`end ${charge.id}`);
        return { records: [], charge, balance: BALANCED, errors: [] };
      });
      const chargeOf = async (id: string) => {
        const charge = charges[id];
        if (charge instanceof Error) {
          throw charge;
        }
        return charge;
      };
      const providers = new Map<unknown, unknown>([
        [
          ChargesProvider,
          { getChargeByIdLoader: { load: async (id: string) => ({ id, ...(await chargeOf(id)) }) } },
        ],
        [
          SalariesProvider,
          {
            getSalaryRecordsByChargeIdLoader: {
              load: async (id: string) => ((await chargeOf(id)).hasSalaryRecords ? [{}] : []),
            },
          },
        ],
        [
          TransactionsProvider,
          {
            transactionsByChargeIDLoader: {
              load: async (id: string) => [{ event_date: (await chargeOf(id)).paidOn }],
            },
          },
        ],
      ]);
      const { injector } = contextWith({ lockChargeLedger: async () => [] });
      const context = {
        injector: { get: (token: never) => providers.get(token) ?? injector.get(token) },
      } as unknown as GraphQLModules.ModuleContext;

      const results = await regenerate({}, { chargeIds: Object.keys(charges) }, context, info);
      return { events, results: results as Array<{ charge?: { id: string }; message?: string }> };
    }

    it('generates those without salary records one at a time, oldest month first', async () => {
      const charges: Record<string, BatchCharge> = {
        july: { type: 'PAYROLL', paidOn: '2026-08-09' },
        invoice: { type: 'COMMON', paidOn: '2026-01-05' },
        recorded: { type: 'PAYROLL', paidOn: '2026-10-08', hasSalaryRecords: true },
        may: { type: 'PAYROLL', paidOn: '2026-06-08' },
        rent: { type: 'COMMON', paidOn: '2026-01-06' },
        // the next charges to run, after five at once
        phone: { type: 'COMMON', paidOn: '2026-01-07' },
        april: { type: 'PAYROLL', paidOn: '2026-05-07' },
        june: { type: 'PAYROLL', paidOn: '2026-07-08' },
      };
      const { events, results } = await regenerateBatch(charges);

      const months = ['april', 'may', 'june', 'july'];
      expect(events.filter(event => months.includes(event.split(' ')[1]))).toEqual(
        months.flatMap(month => [`start ${month}`, `end ${month}`]),
      );
      // the others keep their place, and still run at once
      expect(events.slice(0, 4).sort()).toEqual([
        'start april',
        'start invoice',
        'start recorded',
        'start rent',
      ]);
      // each answer stands where its charge was asked for
      expect(results.map(result => result.charge?.id)).toEqual(Object.keys(charges));
    });

    it('goes on when a charge cannot be read', async () => {
      const { results } = await regenerateBatch({
        june: { type: 'PAYROLL', paidOn: '2026-07-08' },
        broken: new Error('cannot be read'),
        may: { type: 'PAYROLL', paidOn: '2026-06-08' },
      });
      expect(results).toEqual([
        expect.objectContaining({ charge: expect.objectContaining({ id: 'june' }) }),
        { __typename: 'CommonError', message: expect.stringContaining('cannot be read') },
        expect.objectContaining({ charge: expect.objectContaining({ id: 'may' }) }),
      ]);
    });
  });
});
