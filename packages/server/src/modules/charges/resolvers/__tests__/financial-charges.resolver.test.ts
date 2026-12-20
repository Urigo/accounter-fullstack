import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { financialChargesResolvers } from '../financial-charges.resolver.js';

function charge(id: string, taxCategoryId: string, description: string) {
  return {
    id,
    tax_category_id: taxCategoryId,
    user_description: description,
    business_array: [] as string[],
  };
}

const CATEGORIES = {
  revaluation: 'cat-revaluation',
  tax: 'cat-tax',
  depreciation: 'cat-depreciation',
  recovery: 'cat-recovery',
  vacation: 'cat-vacation',
  bank: 'cat-bank',
  fairValue: 'cat-fair-value',
};

const adminContext = {
  ownerId: 'owner-1',
  authorities: { taxExpensesTaxCategoryId: CATEGORIES.tax },
  foreignSecurities: {
    taxCategories: { FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: CATEGORIES.fairValue },
  },
  general: {
    taxCategories: { exchangeRevaluationTaxCategoryId: CATEGORIES.revaluation },
  },
  depreciation: { accumulatedDepreciationTaxCategoryId: CATEGORIES.depreciation },
  salaries: {
    recoveryReserveTaxCategoryId: CATEGORIES.recovery,
    vacationReserveTaxCategoryId: CATEGORIES.vacation,
  },
  bankDeposits: {
    bankDepositInterestIncomeTaxCategoryId: CATEGORIES.bank,
    bankDepositBusinessId: 'bank-deposit-business',
  },
};

// All ledger-less (no ledger, document or transaction dates). The 2024 tax charge comes first in
// the list to prove the year filter picks 2025; the 2025 tax charge has an edited description.
const allFinancialCharges = [
  charge('tax-2024', CATEGORIES.tax, 'Tax expenses charge for 2024'),
  charge('reval-2025', CATEGORIES.revaluation, 'Revaluation charge for 2025-12-31'),
  charge('tax-2025', CATEGORIES.tax, 'Edited annual tax charge 2025'),
  charge('dep-2025', CATEGORIES.depreciation, 'Depreciation charge for 2025'),
  charge('recovery-2025', CATEGORIES.recovery, 'Recovery reserve charge for 2025'),
  charge('vacation-2025', CATEGORIES.vacation, 'Vacation reserves charge for 2025'),
  charge('bank-2025', CATEGORIES.bank, 'Bank deposits revaluation charge for 2025-12-31'),
  charge('fv-2025', CATEGORIES.fairValue, 'Securities fair value adjustment for 2025-12-31'),
];

const getChargesByFilters = vi.fn(async (filters: { fromAnyDate?: string | null }) =>
  // The date-filtered query misses every ledger-less charge above.
  filters.fromAnyDate ? [] : allFinancialCharges,
);

const injector = {
  get(token: unknown) {
    if (token === AdminContextProvider) {
      return { getVerifiedAdminContext: async () => adminContext };
    }
    if (token === ChargesProvider) {
      return { getChargesByFilters };
    }
    throw new Error('unexpected provider');
  },
};

type Result = Record<
  string,
  { id?: string } | boolean | string | undefined
> & {
  securitiesFairValueChargeRequired: boolean;
};
const resolver = financialChargesResolvers.Query as unknown as {
  annualFinancialCharges: (
    parent: unknown,
    args: { year: string },
    context: { injector: unknown },
  ) => Promise<Result>;
};

describe('annualFinancialCharges', () => {
  it('finds all six annual charges and the fair-value charge by tax category, with no ledger dates', async () => {
    const result = await resolver.annualFinancialCharges({}, { year: '2025-12-31' }, { injector });

    expect(result).toMatchObject({
      id: '2025-12-31-financial-charges',
      revaluationCharge: { id: 'reval-2025' },
      taxExpensesCharge: { id: 'tax-2025' },
      depreciationCharge: { id: 'dep-2025' },
      recoveryReserveCharge: { id: 'recovery-2025' },
      vacationReserveCharge: { id: 'vacation-2025' },
      bankDepositsRevaluationCharge: { id: 'bank-2025' },
      securitiesFairValueCharge: { id: 'fv-2025' },
      securitiesFairValueChargeRequired: true,
    });
    expect(getChargesByFilters).toHaveBeenCalledWith({
      ownerIds: ['owner-1'],
      type: 'FINANCIAL',
    });
  });

  it('finds charges with ledger dates from the date-filtered query', async () => {
    getChargesByFilters.mockImplementationOnce(async () => [
      {
        ...charge('tax-2025-dated', CATEGORIES.tax, 'Renamed description with no year'),
        business_array: [CATEGORIES.tax],
      },
    ]);
    const result = await resolver.annualFinancialCharges({}, { year: '2025-12-31' }, { injector });
    expect(result.taxExpensesCharge).toMatchObject({ id: 'tax-2025-dated' });
  });
});
