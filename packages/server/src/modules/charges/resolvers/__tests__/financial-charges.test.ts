import type { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { generateLedgerRecordsForFinancialCharge } from '../../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import { ChargeTagsProvider } from '../../../tags/providers/charge-tags.provider.js';
import { TagsProvider } from '../../../tags/providers/tags.provider.js';
import {
  FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
  type FinancialChargeKind,
} from '../../helpers/financial-charge-lookup.helper.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { financialChargesResolvers } from '../financial-charges.resolver.js';

/**
 * The year-end financial charges are generated once per period (#5251): the generate mutations
 * refuse a charge the business already has, `generateFinancialCharges` creates only the missing
 * ones, and two concurrent requests cannot both create the same one.
 *
 * The charges live in an in-memory table here. A charge is found by the tax category it was created
 * with and the period its description names (#5849), whether or not it has a ledger: its ledger's
 * counterparties and dates are kept only to show that they do not count.
 */

vi.mock(
  '../../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js',
  () => ({ generateLedgerRecordsForFinancialCharge: vi.fn() }),
);

const OWNER_ID = 'b0000000-0000-4000-8000-000000000001';
const TAG_ID = 'a0000000-0000-4000-8000-000000000001';

const TAX_CATEGORIES = {
  revaluation: 'c0000000-0000-4000-8000-000000000001',
  bankDepositInterest: 'c0000000-0000-4000-8000-000000000002',
  bankDepositBusiness: 'c0000000-0000-4000-8000-000000000003',
  taxExpenses: 'c0000000-0000-4000-8000-000000000004',
  depreciation: 'c0000000-0000-4000-8000-000000000005',
  recoveryReserve: 'c0000000-0000-4000-8000-000000000006',
  vacationReserve: 'c0000000-0000-4000-8000-000000000007',
  fairValueAdjustment: 'c0000000-0000-4000-8000-000000000008',
  fairValueGain: 'c0000000-0000-4000-8000-000000000009',
  fairValueLoss: 'c0000000-0000-4000-8000-00000000000a',
};

const ADMIN_CONTEXT = {
  ownerId: OWNER_ID,
  ledgerLock: '2023-12-31',
  general: { taxCategories: { exchangeRevaluationTaxCategoryId: TAX_CATEGORIES.revaluation } },
  authorities: { taxExpensesTaxCategoryId: TAX_CATEGORIES.taxExpenses },
  bankDeposits: {
    bankDepositBusinessId: TAX_CATEGORIES.bankDepositBusiness,
    bankDepositInterestIncomeTaxCategoryId: TAX_CATEGORIES.bankDepositInterest,
  },
  depreciation: { accumulatedDepreciationTaxCategoryId: TAX_CATEGORIES.depreciation },
  salaries: {
    recoveryReserveTaxCategoryId: TAX_CATEGORIES.recoveryReserve,
    vacationReserveTaxCategoryId: TAX_CATEGORIES.vacationReserve,
  },
  foreignSecurities: {
    taxCategories: {
      FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: TAX_CATEGORIES.fairValueAdjustment,
      FOREIGN_SECURITIES_FAIR_VALUE_GAIN: TAX_CATEGORIES.fairValueGain,
      FOREIGN_SECURITIES_FAIR_VALUE_LOSS: TAX_CATEGORIES.fairValueLoss,
    },
  },
} as unknown as AdminContext;

type StoredCharge = {
  id: string;
  owner_id: string;
  type: string;
  tax_category_id: string;
  user_description: string;
  /** the ledger's counterparties; set once the ledger is generated */
  business_array: string[] | null;
  /** the ledger's date; set once the ledger is generated */
  ledgerDate: string | null;
};

/**
 * What each kind's ledger books to, so the dated lookup recognizes it. The bank deposits
 * revaluation books against the exchange revaluation tax category as well, as its real ledger does.
 */
const LEDGER_COUNTERPARTIES: Record<FinancialChargeKind, string[]> = {
  revaluation: [TAX_CATEGORIES.revaluation],
  bankDepositsRevaluation: [TAX_CATEGORIES.bankDepositBusiness, TAX_CATEGORIES.revaluation],
  taxExpenses: [TAX_CATEGORIES.taxExpenses],
  depreciation: [TAX_CATEGORIES.depreciation],
  recoveryReserve: [TAX_CATEGORIES.recoveryReserve],
  vacationReserve: [TAX_CATEGORIES.vacationReserve],
  securitiesFairValue: [TAX_CATEGORIES.fairValueAdjustment],
};

const CREATED_WITH: Record<FinancialChargeKind, string> = {
  revaluation: TAX_CATEGORIES.revaluation,
  bankDepositsRevaluation: TAX_CATEGORIES.bankDepositInterest,
  taxExpenses: TAX_CATEGORIES.taxExpenses,
  depreciation: TAX_CATEGORIES.depreciation,
  recoveryReserve: TAX_CATEGORIES.recoveryReserve,
  vacationReserve: TAX_CATEGORIES.vacationReserve,
  securitiesFairValue: TAX_CATEGORIES.fairValueAdjustment,
};

let charges: StoredCharge[];
let nextId: number;
const generateCharge = vi.fn();
const insertChargeTag = vi.fn();
const lockFinancialChargeGeneration = vi.fn();
const transaction = vi.fn();

type TransactionClient = { name: string; releases: Array<() => void> };
const TRANSACTION_CLIENT = expect.objectContaining({ name: 'transaction client' });

/** A tiny stand-in for pg_advisory_xact_lock: held by key until the transaction ends */
let heldLocks: Map<string, Promise<void>>;

function chargeId(n: number) {
  return `cc000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function storeCharge(
  kind: FinancialChargeKind,
  description: string,
  ledgerDate: string | null,
): StoredCharge {
  const charge: StoredCharge = {
    id: chargeId(nextId++),
    owner_id: OWNER_ID,
    type: 'FINANCIAL',
    tax_category_id: CREATED_WITH[kind],
    user_description: description,
    business_array: ledgerDate ? LEDGER_COUNTERPARTIES[kind] : null,
    ledgerDate,
  };
  charges.push(charge);
  return charge;
}

function getChargesByFilters(filters: { IDs: string[]; ownerIds: string[] }) {
  return Promise.resolve(
    charges.filter(c => filters.IDs.includes(c.id) && filters.ownerIds.includes(c.owner_id)),
  );
}

function getFinancialChargesByTaxCategories(params: {
  ownerId: string;
  taxCategoryIds: string[];
}) {
  return Promise.resolve(
    charges
      .filter(
        c =>
          c.owner_id === params.ownerId &&
          c.type === 'FINANCIAL' &&
          params.taxCategoryIds.includes(c.tax_category_id),
      )
      .map(({ id, tax_category_id, user_description }) => ({
        id,
        tax_category_id,
        user_description,
      })),
  );
}

function context() {
  const injector = {
    get: (token: unknown) => {
      if (token === ScopeProvider) {
        return { resolveWriteTarget: async (id: string) => id, getReadScope: async (ids: string[]) => ids };
      }
      if (token === AdminContextProvider) {
        return {
          adminContextByOwnerIdLoader: { load: async () => ADMIN_CONTEXT },
          getVerifiedAdminContext: async () => ADMIN_CONTEXT,
        };
      }
      if (token === TenantAwareDBClient) {
        return { transaction };
      }
      if (token === TagsProvider) {
        return { getTagByNameLoader: { load: async () => ({ id: TAG_ID }) } };
      }
      if (token === ChargeTagsProvider) {
        return { insertChargeTag };
      }
      if (token === ChargesProvider) {
        return {
          getChargesByFilters,
          getFinancialChargesByTaxCategories,
          lockFinancialChargeGeneration,
          generateCharge,
          getChargeByIdLoader: {
            load: async (id: string) => charges.find(c => c.id === id),
          },
        };
      }
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { injector } as never;
}

type Resolver = (parent: unknown, args: object, context: unknown, info: unknown) => Promise<unknown>;
const mutations = financialChargesResolvers.Mutation as unknown as Record<string, Resolver>;
const queries = financialChargesResolvers.Query as unknown as Record<string, Resolver>;

/** Each single-charge mutation, its arguments for 2025 and the description it creates */
const SINGLE_MUTATIONS: {
  kind: FinancialChargeKind;
  mutation: string;
  args: object;
  description: string;
  name: string;
}[] = [
  {
    kind: 'revaluation',
    mutation: 'generateRevaluationCharge',
    args: { ownerId: OWNER_ID, date: '2025-12-31' },
    description: 'Revaluation charge for 2025-12-31',
    name: 'Revaluation charge for 2025-12-31',
  },
  {
    kind: 'bankDepositsRevaluation',
    mutation: 'generateBankDepositsRevaluationCharge',
    args: { ownerId: OWNER_ID, date: '2025-12-31' },
    description: 'Bank deposits revaluation charge for 2025-12-31',
    name: 'Bank deposits revaluation charge for 2025',
  },
  {
    kind: 'taxExpenses',
    mutation: 'generateTaxExpensesCharge',
    args: { ownerId: OWNER_ID, year: '2025-12-31' },
    description: 'Tax expenses charge for 2025',
    name: 'Tax expenses charge for 2025',
  },
  {
    kind: 'depreciation',
    mutation: 'generateDepreciationCharge',
    args: { ownerId: OWNER_ID, year: '2025-12-31' },
    description: 'Depreciation charge for 2025',
    name: 'Depreciation charge for 2025',
  },
  {
    kind: 'recoveryReserve',
    mutation: 'generateRecoveryReserveCharge',
    args: { ownerId: OWNER_ID, year: '2025-12-31' },
    description: 'Recovery reserve charge for 2025',
    name: 'Recovery reserve charge for 2025',
  },
  {
    kind: 'vacationReserve',
    mutation: 'generateVacationReserveCharge',
    args: { ownerId: OWNER_ID, year: '2025-12-31' },
    description: 'Vacation reserves charge for 2025',
    name: 'Vacation reserves charge for 2025',
  },
  {
    kind: 'securitiesFairValue',
    mutation: 'generateSecuritiesFairValueCharge',
    args: { ownerId: OWNER_ID, year: '2025-12-31' },
    description: 'Securities fair value charge for 2025',
    name: 'Securities fair value charge for 2025',
  },
];

function kindOfDescription(description: string): FinancialChargeKind {
  // longest first: "Bank deposits revaluation" also contains "revaluation"
  const match = [...SINGLE_MUTATIONS]
    .sort((a, b) => b.description.length - a.description.length)
    .find(m => description.startsWith(m.description.split(' for ')[0]!));
  return match!.kind;
}

beforeEach(() => {
  charges = [];
  nextId = 1;
  heldLocks = new Map();
  vi.mocked(generateLedgerRecordsForFinancialCharge).mockReset();
  // a generated ledger dates the charge on December 31 (on the date for a revaluation)
  vi.mocked(generateLedgerRecordsForFinancialCharge).mockImplementation(async charge => {
    const stored = charges.find(c => c.id === (charge as { id: string }).id)!;
    const kind = kindOfDescription(stored.user_description);
    stored.business_array = LEDGER_COUNTERPARTIES[kind];
    stored.ledgerDate =
      kind === 'revaluation'
        ? stored.user_description.slice(-10)
        : `${stored.user_description.match(/\d{4}/)![0]}-12-31`;
    return null as never;
  });
  generateCharge.mockReset().mockImplementation(
    async (params: { userDescription: string; taxCategoryId: string }) => {
      const kind = kindOfDescription(params.userDescription);
      return storeCharge(kind, params.userDescription, null);
    },
  );
  insertChargeTag.mockReset().mockResolvedValue(undefined);
  lockFinancialChargeGeneration
    .mockReset()
    .mockImplementation(
      async (
        { ownerId, kind, period }: { ownerId: string; kind: string; period: string },
        client: TransactionClient,
      ) => {
        const key = `${ownerId}:${kind}:${period}`;
        while (heldLocks.has(key)) {
          await heldLocks.get(key);
        }
        let release!: () => void;
        heldLocks.set(
          key,
          new Promise<void>(resolve => {
            release = () => {
              heldLocks.delete(key);
              resolve();
            };
          }),
        );
        client.releases.push(release);
      },
    );
  transaction.mockReset().mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
    const client: TransactionClient = { name: 'transaction client', releases: [] };
    try {
      return await fn(client);
    } finally {
      // released when the transaction ends, as pg_advisory_xact_lock is
      for (const release of client.releases) release();
    }
  });
});

describe.each(SINGLE_MUTATIONS)('$mutation', ({ kind, mutation, args, description, name }) => {
  it('creates the charge when the business has none for the period', async () => {
    const charge = (await mutations[mutation]!(null, args, context(), {})) as StoredCharge;

    expect(charge.user_description).toBe(description);
    expect(charges).toHaveLength(1);
    expect(generateCharge).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER_ID, taxCategoryId: CREATED_WITH[kind] }),
      TRANSACTION_CLIENT,
    );
    expect(lockFinancialChargeGeneration).toHaveBeenCalledWith(
      {
        ownerId: OWNER_ID,
        kind,
        period: '2025-12-31',
      },
      TRANSACTION_CLIENT,
    );
    expect(generateLedgerRecordsForFinancialCharge).toHaveBeenCalledTimes(1);
  });

  it('refuses a charge that already exists for the period, and creates nothing', async () => {
    const existing = storeCharge(kind, description, '2025-12-31');

    const error = (await mutations[mutation]!(null, args, context(), {}).catch(
      e => e,
    )) as GraphQLError;

    expect(error.message).toBe(`${name} already exists (charge ID="${existing.id}")`);
    expect(error.extensions).toMatchObject({
      code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
      kind,
      chargeId: existing.id,
    });
    expect(generateCharge).not.toHaveBeenCalled();
    expect(charges).toHaveLength(1);
  });

  it('refuses a charge that exists without a ledger', async () => {
    const existing = storeCharge(kind, description, null);

    const error = (await mutations[mutation]!(null, args, context(), {}).catch(
      e => e,
    )) as GraphQLError;

    expect(error.extensions).toMatchObject({
      code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
      chargeId: existing.id,
    });
    expect(generateCharge).not.toHaveBeenCalled();
  });

  it('creates the charge when the existing one is of another year', async () => {
    storeCharge(kind, description.replace('2025', '2024'), '2024-12-31');

    await mutations[mutation]!(null, args, context(), {});

    expect(charges).toHaveLength(2);
  });

  it('lets only one of two concurrent requests create the charge', async () => {
    const results = await Promise.allSettled([
      mutations[mutation]!(null, args, context(), {}),
      mutations[mutation]!(null, args, context(), {}),
    ]);

    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter(r => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(((rejected[0] as PromiseRejectedResult).reason as GraphQLError).extensions?.code).toBe(
      FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
    );
    expect(charges).toHaveLength(1);
  });
});

describe('generateRevaluationCharge', () => {
  it('treats another date of the same year as another period', async () => {
    storeCharge('revaluation', 'Revaluation charge for 2025-06-30', '2025-06-30');

    await mutations.generateRevaluationCharge!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    );

    expect(charges).toHaveLength(2);
  });
});

describe('the exchange revaluation and the bank deposits revaluation of one year end', () => {
  it('generates the exchange revaluation after the bank deposits revaluation', async () => {
    const bankDeposits = (await mutations.generateBankDepositsRevaluationCharge!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    )) as StoredCharge;
    // its ledger books against the exchange revaluation tax category too
    expect(bankDeposits.business_array).toContain(TAX_CATEGORIES.revaluation);

    const revaluation = (await mutations.generateRevaluationCharge!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    )) as StoredCharge;

    expect(revaluation.id).not.toBe(bankDeposits.id);
    expect(charges).toHaveLength(2);

    const result = (await queries.annualFinancialCharges!(
      null,
      { ownerId: OWNER_ID, year: '2025-12-31' },
      context(),
      {},
    )) as Record<string, StoredCharge | null | undefined>;
    expect(result.revaluationCharge?.id).toBe(revaluation.id);
    expect(result.bankDepositsRevaluationCharge?.id).toBe(bankDeposits.id);
  });

  it('creates the exchange revaluation in bulk when only the bank deposits one exists', async () => {
    storeCharge(
      'bankDepositsRevaluation',
      'Bank deposits revaluation charge for 2025-12-31',
      '2025-12-31',
    );

    await mutations.generateFinancialCharges!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    );

    expect(
      generateCharge.mock.calls.map(([params]) => (params as { userDescription: string }).userDescription),
    ).toContain('Revaluation charge for 2025-12-31');
  });
});

describe('a yearly charge requested with a date inside the year', () => {
  it('is refused when the year already has one', async () => {
    storeCharge('recoveryReserve', 'Recovery reserve charge for 2025', '2025-12-31');

    const error = (await mutations.generateRecoveryReserveCharge!(
      null,
      { ownerId: OWNER_ID, year: '2025-03-01' },
      context(),
      {},
    ).catch(e => e)) as GraphQLError;

    expect(error.extensions?.code).toBe(FINANCIAL_CHARGE_ALREADY_EXISTS_CODE);
  });
});

describe('generateFinancialCharges', () => {
  it('creates only the missing charges, the tax expenses last, and returns all of them', async () => {
    const depreciation = storeCharge('depreciation', 'Depreciation charge for 2025', '2025-12-31');
    const recovery = storeCharge('recoveryReserve', 'Recovery reserve charge for 2025', null);

    const result = (await mutations.generateFinancialCharges!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    )) as Record<string, StoredCharge | boolean | string | null | undefined>;

    const createdDescriptions = generateCharge.mock.calls.map(
      ([params]) => (params as { userDescription: string }).userDescription,
    );
    expect(createdDescriptions).toEqual([
      'Revaluation charge for 2025-12-31',
      'Bank deposits revaluation charge for 2025-12-31',
      'Vacation reserves charge for 2025',
      'Securities fair value charge for 2025',
      'Tax expenses charge for 2025',
    ]);
    expect((result.depreciationCharge as StoredCharge).id).toBe(depreciation.id);
    expect((result.recoveryReserveCharge as StoredCharge).id).toBe(recovery.id);
    for (const slot of [
      'revaluationCharge',
      'bankDepositsRevaluationCharge',
      'vacationReserveCharge',
      'securitiesFairValueCharge',
      'taxExpensesCharge',
    ]) {
      expect(result[slot]).toBeTruthy();
    }
    expect(charges).toHaveLength(7);
  });

  it('creates nothing when every charge exists', async () => {
    for (const { kind, description } of SINGLE_MUTATIONS) {
      storeCharge(kind, description, '2025-12-31');
    }

    await mutations.generateFinancialCharges!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    );

    expect(generateCharge).not.toHaveBeenCalled();
  });
});

describe('annualFinancialCharges', () => {
  it('reports a charge that has no ledger yet, so the step offers no second generation', async () => {
    const recovery = storeCharge('recoveryReserve', 'Recovery reserve charge for 2025', null);
    const revaluation = storeCharge('revaluation', 'Revaluation charge for 2025-12-31', '2025-12-31');

    const result = (await queries.annualFinancialCharges!(
      null,
      { ownerId: OWNER_ID, year: '2025-12-31' },
      context(),
      {},
    )) as Record<string, StoredCharge | null | undefined>;

    expect(result.recoveryReserveCharge?.id).toBe(recovery.id);
    expect(result.revaluationCharge?.id).toBe(revaluation.id);
    expect(result.depreciationCharge ?? null).toBeNull();
  });
});

/** A charge made by hand, with its own tax category, description, ledger counterparties and date */
function storeManualCharge(params: {
  taxCategoryId: string;
  description: string;
  businessArray: string[];
  ledgerDate: string;
}): StoredCharge {
  const charge: StoredCharge = {
    id: chargeId(nextId++),
    owner_id: OWNER_ID,
    type: 'FINANCIAL',
    tax_category_id: params.taxCategoryId,
    user_description: params.description,
    business_array: params.businessArray,
    ledgerDate: params.ledgerDate,
  };
  charges.push(charge);
  return charge;
}

type AnnualResult = Record<string, StoredCharge | null | undefined> & {
  ambiguousCharges: { kind: string; charges: StoredCharge[] }[];
};

async function annualCharges(year: string): Promise<AnnualResult> {
  return (await queries.annualFinancialCharges!(
    null,
    { ownerId: OWNER_ID, year },
    context(),
    {},
  )) as AnnualResult;
}

const MANUAL_TAX_CATEGORY = 'c0000000-0000-4000-8000-0000000000ff';

describe('annualFinancialCharges finds each slot by the charge generated for it (#5849)', () => {
  it('does not take a manual charge whose ledger lines fall on December 31 of two years', async () => {
    const depreciation2024 = storeCharge('depreciation', 'Depreciation charge for 2024', '2024-12-31');
    // a correction moving depreciation from 2024 to 2025: it books to accumulated depreciation on
    // 31/12/2024 and on 31/12/2025, and its description names both years
    storeManualCharge({
      taxCategoryId: MANUAL_TAX_CATEGORY,
      description: 'Depreciation catch-up moved from 2024 to 2025',
      businessArray: [TAX_CATEGORIES.depreciation],
      ledgerDate: '2024-12-31',
    });

    const result2024 = await annualCharges('2024-12-31');
    expect(result2024.depreciationCharge?.id).toBe(depreciation2024.id);
    expect(result2024.ambiguousCharges).toEqual([]);

    const result2025 = await annualCharges('2025-12-31');
    expect(result2025.depreciationCharge).toBeNull();
    expect(result2025.ambiguousCharges).toEqual([]);
  });

  it('lets 2025 be generated although the manual charge books depreciation on 31/12/2025', async () => {
    storeManualCharge({
      taxCategoryId: MANUAL_TAX_CATEGORY,
      description: 'Depreciation catch-up moved from 2024 to 2025',
      businessArray: [TAX_CATEGORIES.depreciation],
      ledgerDate: '2025-12-31',
    });

    await mutations.generateDepreciationCharge!(
      null,
      { ownerId: OWNER_ID, year: '2025-12-31' },
      context(),
      {},
    );

    expect(charges).toHaveLength(2);
  });

  it('does not fill the bank deposits slot with a revaluation that revalues the deposits too', async () => {
    const revaluation = storeManualCharge({
      taxCategoryId: TAX_CATEGORIES.revaluation,
      description: 'Revaluation charge for 2025-12-31',
      businessArray: [TAX_CATEGORIES.revaluation, TAX_CATEGORIES.bankDepositBusiness],
      ledgerDate: '2025-12-31',
    });

    const result = await annualCharges('2025-12-31');

    expect(result.revaluationCharge?.id).toBe(revaluation.id);
    expect(result.bankDepositsRevaluationCharge).toBeNull();
    expect(result.ambiguousCharges).toEqual([]);
  });

  it('reports two generated charges of one slot and year instead of picking one', async () => {
    const first = storeCharge('depreciation', 'Depreciation charge for 2025', '2025-12-31');
    const second = storeCharge('depreciation', 'Depreciation charge for 2025', null);
    const recovery = storeCharge('recoveryReserve', 'Recovery reserve charge for 2025', null);

    const result = await annualCharges('2025-12-31');

    expect(result.depreciationCharge).toBeNull();
    expect(result.ambiguousCharges).toEqual([
      { id: '2025-12-31-financial-charges-depreciation', kind: 'DEPRECIATION', charges: [first, second] },
    ]);
    expect(result.recoveryReserveCharge?.id).toBe(recovery.id);
  });

  it('still finds a generated charge whose description was edited, as long as it names the year', async () => {
    const tax = storeCharge('taxExpenses', 'Tax expenses 2025 (after the assessment)', null);

    const result = await annualCharges('2025-12-31');

    expect(result.taxExpensesCharge?.id).toBe(tax.id);
  });

  it('takes the year from the description, not from the ledger date', async () => {
    // a 2024 charge whose ledger was regenerated onto 2025 still is the 2024 charge
    const vacation = storeCharge('vacationReserve', 'Vacation reserves charge for 2024', '2025-12-31');

    expect((await annualCharges('2025-12-31')).vacationReserveCharge).toBeNull();
    expect((await annualCharges('2024-12-31')).vacationReserveCharge?.id).toBe(vacation.id);
  });

  it('matches an exchange revaluation by its date, not only its year', async () => {
    storeCharge('revaluation', 'Revaluation charge for 2025-06-30', '2025-06-30');

    expect((await annualCharges('2025-12-31')).revaluationCharge).toBeNull();
  });
});

describe('two charges of one slot and year', () => {
  it('refuse a third one', async () => {
    const first = storeCharge('depreciation', 'Depreciation charge for 2025', '2025-12-31');
    storeCharge('depreciation', 'Depreciation charge for 2025', '2025-12-31');

    const error = (await mutations.generateDepreciationCharge!(
      null,
      { ownerId: OWNER_ID, year: '2025-12-31' },
      context(),
      {},
    ).catch(e => e)) as GraphQLError;

    expect(error.extensions).toMatchObject({
      code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
      chargeId: first.id,
    });
  });

  it('are skipped and reported by generateFinancialCharges', async () => {
    const first = storeCharge('depreciation', 'Depreciation charge for 2025', '2025-12-31');
    const second = storeCharge('depreciation', 'Depreciation charge for 2025', '2025-12-31');

    const result = (await mutations.generateFinancialCharges!(
      null,
      { ownerId: OWNER_ID, date: '2025-12-31' },
      context(),
      {},
    )) as AnnualResult;

    const createdDescriptions = generateCharge.mock.calls.map(
      ([params]) => (params as { userDescription: string }).userDescription,
    );
    expect(createdDescriptions).not.toContain('Depreciation charge for 2025');
    expect(result.depreciationCharge).toBeNull();
    expect(result.ambiguousCharges).toEqual([
      { id: '2025-12-31-financial-charges-depreciation', kind: 'DEPRECIATION', charges: [first, second] },
    ]);
  });
});
