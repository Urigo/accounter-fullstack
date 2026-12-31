import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_UUID } from '../../../../shared/constants.js';
import { BusinessTripEmployeePaymentsProvider } from '../../../business-trips/providers/business-trips-employee-payments.provider.js';
import { DepreciationDisposalsProvider } from '../../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../../depreciation/providers/depreciation.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { SecurityExecutionChargesProvider } from '../../../foreign-securities/providers/security-execution-charges.provider.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { ChargeDiscussionsProvider } from '../../providers/charge-discussions.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { deleteCharges } from '../delete-charges.helper.js';
import {
  chargesEmptiedByMove,
  deleteChargesIfEmpty,
  isChargeEmpty,
  refuseAgentMoveThatEmptiesCharge,
} from '../delete-empty-charges.helper.js';

vi.mock('../delete-charges.helper.js', () => ({
  deleteCharges: vi.fn(),
}));

const CHARGE_A = 'cc000000-0000-4000-8000-00000000000a';
const CHARGE_B = 'cc000000-0000-4000-8000-00000000000b';

type ChargeContent = {
  transactions?: number;
  documents?: number;
  miscExpenses?: number;
  salaries?: number;
  businessTripEmployeePayments?: number;
  depreciation?: number;
  depreciationDisposals?: number;
  securityExecutions?: number;
  discussions?: number;
};

function buildInjector(
  contents: Record<string, ChargeContent>,
  { missingCharges = [] }: { missingCharges?: string[] } = {},
) {
  const rows = (count = 0) => Array.from({ length: count }, (_, i) => ({ id: String(i) }));
  const loader = (key: keyof ChargeContent) => ({
    load: vi.fn(async (chargeId: string) => rows(contents[chargeId]?.[key])),
    clear: vi.fn(),
  });

  const transactionsLoader = loader('transactions');
  const documentsLoader = loader('documents');
  const miscExpensesLoader = loader('miscExpenses');
  const linkedRecordLoaders = {
    salaries: loader('salaries'),
    businessTripEmployeePayments: loader('businessTripEmployeePayments'),
    depreciation: loader('depreciation'),
    depreciationDisposals: loader('depreciationDisposals'),
    securityExecutions: loader('securityExecutions'),
    discussions: loader('discussions'),
  };
  const invalidateCharge = vi.fn();

  const injector = {
    get: (token: unknown) => {
      if (token === TransactionsProvider) {
        return { transactionsByChargeIDLoader: transactionsLoader };
      }
      if (token === DocumentsProvider) {
        return { getDocumentsByChargeIdLoader: documentsLoader };
      }
      if (token === MiscExpensesProvider) {
        return { getExpensesByChargeIdLoader: miscExpensesLoader };
      }
      if (token === SalariesProvider) {
        return { getSalaryRecordsByChargeIdLoader: linkedRecordLoaders.salaries };
      }
      if (token === BusinessTripEmployeePaymentsProvider) {
        return {
          getBusinessTripEmployeePaymentsByChargeIdLoader:
            linkedRecordLoaders.businessTripEmployeePayments,
        };
      }
      if (token === DepreciationProvider) {
        return { getDepreciationRecordsByChargeIdLoader: linkedRecordLoaders.depreciation };
      }
      if (token === DepreciationDisposalsProvider) {
        return { getDisposalsByChargeIdLoader: linkedRecordLoaders.depreciationDisposals };
      }
      if (token === SecurityExecutionChargesProvider) {
        return { linkedExecutionIdsByChargeIdLoader: linkedRecordLoaders.securityExecutions };
      }
      if (token === ChargeDiscussionsProvider) {
        return { discussionIdsByChargeIdLoader: linkedRecordLoaders.discussions };
      }
      if (token === ChargesProvider) {
        return {
          getChargeByIdLoader: {
            load: vi.fn(async (id: string) => (missingCharges.includes(id) ? undefined : { id })),
          },
          invalidateCharge,
        };
      }
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;

  return {
    injector,
    loaders: [
      transactionsLoader,
      documentsLoader,
      miscExpensesLoader,
      ...Object.values(linkedRecordLoaders),
    ],
    invalidateCharge,
  };
}

describe('isChargeEmpty', () => {
  it('is empty only when there are no records of any kind', async () => {
    const { injector } = buildInjector({
      [CHARGE_A]: {},
      [CHARGE_B]: { miscExpenses: 1 },
    });

    await expect(isChargeEmpty(CHARGE_A, injector)).resolves.toBe(true);
    await expect(isChargeEmpty(CHARGE_B, injector)).resolves.toBe(false);
  });

  it('is not empty while it books a securities execution directly', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { securityExecutions: 1 } });

    await expect(isChargeEmpty(CHARGE_A, injector)).resolves.toBe(false);
  });

  it('ignores securities executions the user dismisses by deleting the charge', async () => {
    const { injector } = buildInjector({
      [CHARGE_A]: { securityExecutions: 1 },
      [CHARGE_B]: { securityExecutions: 1, transactions: 1 },
    });

    await expect(
      isChargeEmpty(CHARGE_A, injector, { dismissSecurityExecutions: true }),
    ).resolves.toBe(true);
    await expect(
      isChargeEmpty(CHARGE_B, injector, { dismissSecurityExecutions: true }),
    ).resolves.toBe(false);
  });

  it('is not empty while it has discussions of its own', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { discussions: 1 } });

    await expect(isChargeEmpty(CHARGE_A, injector)).resolves.toBe(false);
    await expect(
      isChargeEmpty(CHARGE_A, injector, { dismissSecurityExecutions: true }),
    ).resolves.toBe(false);
  });

  it('ignores discussions a user deletes with the charge', async () => {
    const { injector } = buildInjector({
      [CHARGE_A]: { discussions: 2 },
      [CHARGE_B]: { discussions: 1, documents: 1 },
    });

    await expect(isChargeEmpty(CHARGE_A, injector, { deleteDiscussions: true })).resolves.toBe(
      true,
    );
    await expect(isChargeEmpty(CHARGE_B, injector, { deleteDiscussions: true })).resolves.toBe(
      false,
    );
  });

  it('clears the per-charge loaders before counting', async () => {
    const { injector, loaders } = buildInjector({});

    await isChargeEmpty(CHARGE_A, injector);

    for (const loader of loaders) {
      expect(loader.clear).toHaveBeenCalledWith(CHARGE_A);
      expect(loader.clear.mock.invocationCallOrder[0]).toBeLessThan(
        loader.load.mock.invocationCallOrder[0],
      );
    }
  });
});

describe('chargesEmptiedByMove', () => {
  it('names a charge that holds nothing but the records that are leaving', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { transactions: 2 } });

    await expect(
      chargesEmptiedByMove([CHARGE_A], { transactionIds: ['0', '1'] }, injector),
    ).resolves.toEqual([CHARGE_A]);
  });

  it.each([
    ['one of its transactions stays', { transactions: 2 }, { transactionIds: ['0'] }],
    ['it also holds a document', { transactions: 1, documents: 1 }, { transactionIds: ['0'] }],
    ['it also holds a misc expense', { documents: 1, miscExpenses: 1 }, { documentIds: ['0'] }],
    ['it also holds a salary record', { transactions: 1, salaries: 1 }, { transactionIds: ['0'] }],
    [
      'it books a securities execution directly',
      { miscExpenses: 1, securityExecutions: 1 },
      { miscExpenseIds: ['0'] },
    ],
    [
      'it has discussions of its own',
      { transactions: 1, discussions: 1 },
      { transactionIds: ['0'] },
    ],
    [
      'the ids that leave are of another kind of record',
      { transactions: 1 },
      { documentIds: ['0'], miscExpenseIds: ['0'] },
    ],
  ] as const)('does not name a charge when %s', async (_label, content, leaving) => {
    const { injector } = buildInjector({ [CHARGE_A]: content });

    await expect(chargesEmptiedByMove([CHARGE_A], leaving, injector)).resolves.toEqual([]);
  });

  it('takes records of several kinds leaving together', async () => {
    const { injector } = buildInjector({
      [CHARGE_A]: { transactions: 1, documents: 1, miscExpenses: 1 },
    });

    await expect(
      chargesEmptiedByMove(
        [CHARGE_A],
        { transactionIds: ['0'], documentIds: ['0'], miscExpenseIds: ['0'] },
        injector,
      ),
    ).resolves.toEqual([CHARGE_A]);
  });

  it('never names the charge the records move into, an absent id or the EMPTY_UUID', async () => {
    const { injector } = buildInjector({
      [CHARGE_A]: { transactions: 1 },
      [CHARGE_B]: { transactions: 1 },
    });

    await expect(
      chargesEmptiedByMove(
        [CHARGE_A, CHARGE_A, CHARGE_B, null, undefined, '', EMPTY_UUID],
        { transactionIds: ['0'] },
        injector,
        { keepChargeIds: [CHARGE_B] },
      ),
    ).resolves.toEqual([CHARGE_A]);
  });

  it('reads the charge as it is now, not as an earlier read cached it', async () => {
    const { injector, loaders } = buildInjector({ [CHARGE_A]: { transactions: 1 } });

    await chargesEmptiedByMove([CHARGE_A], { transactionIds: ['0'] }, injector);

    for (const loader of loaders) {
      expect(loader.clear.mock.invocationCallOrder[0]).toBeLessThan(
        loader.load.mock.invocationCallOrder[0],
      );
    }
  });
});

describe('refuseAgentMoveThatEmptiesCharge', () => {
  const requestOf = (agent?: string) =>
    new Request('http://test/graphql', {
      headers: agent === undefined ? {} : { 'x-agent-client': agent },
    });

  it('refuses an agent the move that would leave a charge empty, and names the way on', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { transactions: 1 } });

    await expect(
      refuseAgentMoveThatEmptiesCharge(
        { injector, request: requestOf('accounter-mcp/1.0') },
        [CHARGE_A],
        { transactionIds: ['0'] },
        [CHARGE_B],
      ),
    ).rejects.toMatchObject({
      message: expect.stringMatching(
        new RegExp(`^Not applied: this would leave charge "${CHARGE_A}" with nothing in it.*mergeCharges.*deleteCharge`),
      ),
      extensions: { code: 'AGENT_WOULD_DELETE_CHARGE', chargeIds: [CHARGE_A] },
    });
  });

  it('lets an agent make a move that leaves the charge with only its discussions', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { transactions: 1, discussions: 1 } });

    await expect(
      refuseAgentMoveThatEmptiesCharge(
        { injector, request: requestOf('accounter-mcp/1.0') },
        [CHARGE_A],
        { transactionIds: ['0'] },
        [CHARGE_B],
      ),
    ).resolves.toBeUndefined();
  });

  it('holds a request whose agent header names nothing to the same rule', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { documents: 1 } });

    await expect(
      refuseAgentMoveThatEmptiesCharge(
        { injector, request: requestOf('') },
        [CHARGE_A],
        { documentIds: ['0'] },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'AGENT_WOULD_DELETE_CHARGE' } });
  });

  it('lets an agent make a move that leaves something in the charge', async () => {
    const { injector } = buildInjector({ [CHARGE_A]: { transactions: 2 } });

    await expect(
      refuseAgentMoveThatEmptiesCharge(
        { injector, request: requestOf('accounter-mcp/1.0') },
        [CHARGE_A],
        { transactionIds: ['0'] },
        [CHARGE_B],
      ),
    ).resolves.toBeUndefined();
  });

  it('does not look at the charges at all for a request that is not an agent one', async () => {
    const { injector, loaders } = buildInjector({ [CHARGE_A]: { transactions: 1 } });

    await expect(
      refuseAgentMoveThatEmptiesCharge({ injector, request: requestOf() }, [CHARGE_A], {
        transactionIds: ['0'],
      }),
    ).resolves.toBeUndefined();
    await expect(
      refuseAgentMoveThatEmptiesCharge({ injector }, [CHARGE_A], { transactionIds: ['0'] }),
    ).resolves.toBeUndefined();
    for (const loader of loaders) {
      expect(loader.load).not.toHaveBeenCalled();
    }
  });
});

describe('deleteChargesIfEmpty', () => {
  beforeEach(() => {
    vi.mocked(deleteCharges).mockReset().mockResolvedValue(undefined);
  });

  it.each<[string, ChargeContent]>([
    ['a transaction', { transactions: 1 }],
    ['a document', { documents: 1 }],
    ['a misc expense', { miscExpenses: 1 }],
    ['a salary record', { salaries: 1 }],
    ['a business trip employee payment', { businessTripEmployeePayments: 1 }],
    ['a depreciation record', { depreciation: 1 }],
    ['an asset disposal', { depreciationDisposals: 1 }],
    ['a discussion of its own', { discussions: 1 }],
  ])('keeps a charge that still holds %s', async (_, content) => {
    const { injector } = buildInjector({ [CHARGE_A]: content });

    await expect(deleteChargesIfEmpty([CHARGE_A], injector)).resolves.toEqual([]);
    expect(deleteCharges).not.toHaveBeenCalled();
  });

  it('deletes empty charges once each and reports them', async () => {
    const { injector, invalidateCharge } = buildInjector({
      [CHARGE_A]: {},
      [CHARGE_B]: { transactions: 2 },
    });

    const deleted = await deleteChargesIfEmpty([CHARGE_A, CHARGE_A, CHARGE_B], injector);

    expect(deleted).toEqual([CHARGE_A]);
    expect(deleteCharges).toHaveBeenCalledTimes(1);
    expect(deleteCharges).toHaveBeenCalledWith([CHARGE_A], injector);
    expect(invalidateCharge).toHaveBeenCalledWith(CHARGE_A);
  });

  it('ignores kept, empty, EMPTY_UUID and missing ids', async () => {
    const { injector } = buildInjector({}, { missingCharges: [CHARGE_B] });

    const deleted = await deleteChargesIfEmpty(
      [CHARGE_A, CHARGE_B, EMPTY_UUID, null, undefined, ''],
      injector,
      { keepChargeIds: [CHARGE_A] },
    );

    expect(deleted).toEqual([]);
    expect(deleteCharges).not.toHaveBeenCalled();
  });

  it('does not throw when deletion fails, and leaves the charge out of the result', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(deleteCharges).mockImplementation(async ([chargeId]) => {
      if (chargeId === CHARGE_A) {
        throw new Error('FK violation');
      }
    });
    const { injector } = buildInjector({ [CHARGE_A]: {}, [CHARGE_B]: {} });

    const deleted = await deleteChargesIfEmpty([CHARGE_A, CHARGE_B], injector);

    expect(deleted).toEqual([CHARGE_B]);
  });
});
