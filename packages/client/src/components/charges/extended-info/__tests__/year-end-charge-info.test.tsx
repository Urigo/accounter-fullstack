import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Accordion } from '../../../ui/accordion.js';
import { identifyYearEndCharge } from '../../year-end-charge-explanations.js';
import { YearEndChargeInfo, yearOfYearEndCharge } from '../year-end-charge-info.js';

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

const ADMIN_CONTEXT = {
  id: 'owner',
  defaultLocalCurrency: 'ILS',
  taxExpensesTaxCategory: { id: 'tc-tax', name: 'Income tax expenses' },
  taxBusiness: { id: 'b-tax', name: 'Tax Authority' },
  exchangeRateRevaluationTaxCategory: { id: 'tc-reval', name: 'Exchange differences' },
  accumulatedDepreciationTaxCategory: null,
  recoveryReserveTaxCategory: { id: 'tc-recovery', name: 'Recovery provision' },
  vacationReserveTaxCategory: null,
  bankDepositInterestIncomeTaxCategory: null,
  securitiesContext: {
    id: 'owner-securities-context',
    taxCategories: [
      {
        id: 'a',
        key: 'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
        taxCategory: { id: 'tc-fair-value', name: 'Securities revaluation' },
      },
    ],
  },
} as unknown as Parameters<typeof identifyYearEndCharge>[1];

function result(data: unknown) {
  return [{ data, fetching: false, error: undefined }, vi.fn()];
}

function render(charge: {
  taxCategoryId: string | null;
  userDescription?: string | null;
  minEventDate?: string | null;
}) {
  useQueryMock.mockImplementation(({ query }: { query: unknown }) => {
    if (query === 'YearEndChargeInfoQuery') {
      return result({
        charge: {
          id: 'charge-1',
          ownerId: 'owner',
          userDescription: charge.userDescription ?? null,
          minEventDate: charge.minEventDate ?? null,
          taxCategory: charge.taxCategoryId ? { id: charge.taxCategoryId } : null,
        },
      });
    }
    if (query === 'YearEndChargeExplanationsContextQuery') {
      return result({ adminContext: ADMIN_CONTEXT });
    }
    if (query === 'YearEndChargeExplanationsRevaluedQuery') {
      return result({
        taxCategories: [
          { id: 'tc-1', ownerId: 'owner', name: 'Supplier credits', revalueAtYearEnd: true },
        ],
      });
    }
    throw new Error('Unexpected query');
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <Accordion type="multiple">
        <YearEndChargeInfo chargeId="charge-1" />
      </Accordion>,
    ),
  );
}

function openSection() {
  const trigger = [...container!.querySelectorAll('button')].find(button =>
    button.textContent?.includes('How this charge is calculated'),
  );
  if (!trigger) {
    throw new Error('No year-end section');
  }
  act(() => trigger.click());
}

describe('identifyYearEndCharge', () => {
  it("recognises a year-end charge by its own tax category, as the server's ledger does", () => {
    expect(identifyYearEndCharge('tc-tax', ADMIN_CONTEXT)).toBe('taxExpensesCharge');
    expect(identifyYearEndCharge('tc-reval', ADMIN_CONTEXT)).toBe('revaluationCharge');
    expect(identifyYearEndCharge('tc-recovery', ADMIN_CONTEXT)).toBe('recoveryReserveCharge');
    expect(identifyYearEndCharge('tc-fair-value', ADMIN_CONTEXT)).toBe('securitiesFairValueCharge');
  });

  it('recognises no other financial charge, and none while the admin context is unknown', () => {
    expect(identifyYearEndCharge('tc-default', ADMIN_CONTEXT)).toBeNull();
    expect(identifyYearEndCharge(null, ADMIN_CONTEXT)).toBeNull();
    expect(identifyYearEndCharge('tc-tax', undefined)).toBeNull();
  });
});

describe('yearOfYearEndCharge', () => {
  it('reads the year from the generated description, else from the earliest event', () => {
    expect(yearOfYearEndCharge('Tax expenses charge for 2024', '2025-01-01')).toBe(2024);
    expect(yearOfYearEndCharge('Revaluation of accounts 2024-12-31', null)).toBe(2024);
    expect(yearOfYearEndCharge('Manual entry', '2023-12-31')).toBe(2023);
    expect(yearOfYearEndCharge(null, null)).toBeNull();
  });
});

describe('YearEndChargeInfo', () => {
  it("explains a tax expenses charge, naming the business's own tax categories", () => {
    render({ taxCategoryId: 'tc-tax', userDescription: 'Tax expenses charge for 2024' });

    expect(container!.textContent).toContain(
      'How this charge is calculated (Tax Expenses Charge)',
    );
    openSection();
    expect(container!.textContent).toContain('the profit before tax of 2024');
    const links = [...container!.querySelectorAll('a')].map(link => [
      link.textContent,
      link.getAttribute('href'),
    ]);
    expect(links).toContainEqual(['Income tax expenses', '/tax-categories/tc-tax']);
    expect(links).toContainEqual(['Tax Authority', '/businesses/b-tax']);
  });

  it('lists the tax categories revalued at year end once a revaluation charge is opened', () => {
    render({ taxCategoryId: 'tc-reval', userDescription: 'Revaluation of accounts 2024-12-31' });

    expect(useQueryMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ query: 'YearEndChargeExplanationsRevaluedQuery' }),
    );
    openSection();
    expect(container!.textContent).toContain('Supplier credits');
  });

  it('shows nothing for a financial charge that is not a year-end charge', () => {
    render({ taxCategoryId: 'tc-default', userDescription: 'Manual entry 2024' });

    expect(container!.textContent).toBe('');
  });
});
