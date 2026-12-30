import type { GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../../charges/types.js';
import { yearEndInputs, type YearEndInput } from '../../../helpers/year-end-inputs.helper.js';
import type { LedgerGenerationParams } from '../../../types.js';
import { generateLedgerRecordsForFinancialCharge } from '../financial-ledger-generation.resolver.js';
import { generateLedgerRecordsForBalance } from '../financial-ledger-generation/balance-ledger-generation.resolver.js';
import { generateLedgerRecordsForSecuritiesFairValue } from '../financial-ledger-generation/securities-fair-value-ledger-generation.resolver.js';

/**
 * A year-end entry's ledger is stored only when its required inputs are there. Only what computes
 * the inputs and the generators themselves are replaced here. All values are made up.
 */

vi.mock('../../../helpers/year-end-inputs.helper.js', async importOriginal => {
  const original =
    await importOriginal<typeof import('../../../helpers/year-end-inputs.helper.js')>();
  const yearEndInputs = vi.fn();
  return {
    ...original,
    yearEndInputs,
    // the original calls the function of its own module, which a mock does not replace
    assertYearEndInputs: async (slot: never) => {
      const missing = original.missingRequiredInputs(await yearEndInputs(slot));
      if (missing.length > 0) {
        throw original.yearEndInputsMissingError(slot, missing);
      }
    },
  };
});
vi.mock(
  '../financial-ledger-generation/securities-fair-value-ledger-generation.resolver.js',
  () => ({ generateLedgerRecordsForSecuritiesFairValue: vi.fn() }),
);
vi.mock('../financial-ledger-generation/balance-ledger-generation.resolver.js', () => ({
  generateLedgerRecordsForBalance: vi.fn(),
}));

const GENERATED = { records: [], errors: [] };
const adminContext = {
  ownerId: 'owner',
  ledgerLock: undefined as string | undefined,
  defaultTaxCategoryId: 'default',
  authorities: {},
  bankDeposits: {},
  depreciation: {},
  general: { taxCategories: {} },
  salaries: {},
  foreignSecurities: {
    taxCategories: { FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'fair-value' },
  },
};
let storedCharge: IGetChargesByIdsResult;
const context = {
  injector: {
    get: (token: unknown) => {
      switch (token) {
        case AdminContextProvider:
          return { getVerifiedAdminContext: async () => adminContext };
        case ChargesProvider:
          return { getChargeByIdLoader: { load: async () => storedCharge } };
        default:
          throw new Error('unexpected provider requested');
      }
    },
  },
} as unknown as GraphQLModules.Context;
const info = {} as GraphQLResolveInfo;

const generateLedger = generateLedgerRecordsForFinancialCharge as unknown as (
  charge: IGetChargesByIdsResult,
  params: LedgerGenerationParams,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
) => Promise<unknown>;

function generate(params: LedgerGenerationParams, charge: Record<string, unknown> = {}) {
  storedCharge = {
    id: 'charge',
    owner_id: 'owner',
    tax_category_id: 'fair-value',
    user_description: 'Securities fair value charge for 2024',
    ...charge,
  } as unknown as IGetChargesByIdsResult;
  return generateLedger(storedCharge, params, context, info);
}

function price(issue: string | null, required = true, estimated = false): YearEndInput {
  return {
    id: 'price-a',
    kind: 'SECURITY_PRICE',
    required,
    subject: 'Security A',
    subjectId: 'a',
    issue,
    estimated,
  };
}

const STORE = { insertLedgerRecordsIfNotExists: true };
const REGENERATE = { insertLedgerRecordsIfNotExists: false, storedByCaller: true };

beforeEach(() => {
  vi.mocked(yearEndInputs).mockReset();
  vi.mocked(generateLedgerRecordsForSecuritiesFairValue)
    .mockReset()
    .mockResolvedValue(GENERATED as never);
  vi.mocked(generateLedgerRecordsForBalance)
    .mockReset()
    .mockResolvedValue(GENERATED as never);
});

describe.each([
  ['storing a first ledger', STORE],
  ['regenerating', REGENERATE],
])('%s', (_, params) => {
  it('runs in a locked year whatever is missing, so a correction can be posted after it', async () => {
    adminContext.ledgerLock = '2024-12-31';
    try {
      vi.mocked(yearEndInputs).mockResolvedValue([price('No price is set')]);
      expect(await generate(params)).toBe(GENERATED);
    } finally {
      adminContext.ledgerLock = undefined;
    }
  });

  it('runs on an estimated price, though a price is required', async () => {
    vi.mocked(yearEndInputs).mockResolvedValue([price('The one of August is used', true, true)]);
    expect(await generate(params)).toBe(GENERATED);
  });

  it('is refused while a holding has no year-end price, and runs once it has', async () => {
    vi.mocked(yearEndInputs).mockResolvedValue([price('No price is set')]);
    expect(await generate(params)).toEqual({
      __typename: 'CommonError',
      message:
        'Securities fair value charge for 2024 was not generated, because data it is computed from is missing\nSecurity A: No price is set',
    });
    expect(generateLedgerRecordsForSecuritiesFairValue).not.toHaveBeenCalled();

    vi.mocked(yearEndInputs).mockResolvedValue([price(null)]);
    expect(await generate(params)).toBe(GENERATED);
    // the generator gets what it got before the inputs were checked
    expect(generateLedgerRecordsForSecuritiesFairValue).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'charge' }),
      { insertLedgerRecordsIfNotExists: params.insertLedgerRecordsIfNotExists },
      context,
      info,
    );
  });

  it('is not refused for an input that is only pointed out', async () => {
    vi.mocked(yearEndInputs).mockResolvedValue([price('No price is set', false)]);
    expect(await generate(params)).toBe(GENERATED);
  });

  it('says nothing internal when the check itself fails', async () => {
    vi.mocked(yearEndInputs).mockRejectedValue(new Error('relation "x" does not exist'));
    expect(await generate(params)).toEqual({
      __typename: 'CommonError',
      message: 'an unexpected error',
    });
  });
});

describe('without the check', () => {
  it('compares a ledger with its stored records whatever its inputs', async () => {
    expect(await generate({ insertLedgerRecordsIfNotExists: false })).toBe(GENERATED);
    expect(yearEndInputs).not.toHaveBeenCalled();
  });

  it('does not check twice for a caller that did', async () => {
    expect(await generate({ ...STORE, yearEndInputsChecked: true })).toBe(GENERATED);
    expect(yearEndInputs).not.toHaveBeenCalled();
  });

  it('stores a manual balance charge as before', async () => {
    const charge = { tax_category_id: 'default', user_description: 'Correction for 2024' };
    expect(await generate(STORE, charge)).toBe(GENERATED);
    expect(yearEndInputs).not.toHaveBeenCalled();
  });
});
