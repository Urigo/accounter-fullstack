import type { GraphQLResolveInfo } from 'graphql';
import { beforeEach, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../../charges/types.js';
import { yearEndInputs, type YearEndInput } from '../../../helpers/year-end-inputs.helper.js';
import type { LedgerGenerationParams } from '../../../types.js';
import { generateLedgerRecordsForFinancialCharge } from '../financial-ledger-generation.resolver.js';
import { generateLedgerRecordsForSecuritiesFairValue } from '../financial-ledger-generation/securities-fair-value-ledger-generation.resolver.js';

/**
 * A missing required input refuses only the creation of a year-end entry (see
 * `generateFinancialChargeOfKind`). The ledger of an entry that exists is stored from what there is,
 * so a correction or a misc expense of a past year is not held back. All values are made up.
 */

vi.mock('../../../helpers/year-end-inputs.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../helpers/year-end-inputs.helper.js')>()),
  yearEndInputs: vi.fn(),
}));
vi.mock(
  '../financial-ledger-generation/securities-fair-value-ledger-generation.resolver.js',
  () => ({ generateLedgerRecordsForSecuritiesFairValue: vi.fn() }),
);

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
  vi.mocked(yearEndInputs)
    .mockReset()
    .mockResolvedValue([price('No price is set')]);
  vi.mocked(generateLedgerRecordsForSecuritiesFairValue)
    .mockReset()
    .mockResolvedValue(GENERATED as never);
});

it.each([
  ['stores a first ledger', STORE],
  ['regenerates', REGENERATE],
])('%s of an entry that exists, though a required input is missing', async (_, params) => {
  expect(await generate(params)).toBe(GENERATED);
  expect(generateLedgerRecordsForSecuritiesFairValue).toHaveBeenCalledOnce();
  // not even computed: valuing every holding is costly
  expect(yearEndInputs).not.toHaveBeenCalled();
});
