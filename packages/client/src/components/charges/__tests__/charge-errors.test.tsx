import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeErrors, describeRateGap } from '../charge-errors.js';

const { updateCharge, regenerateLedgerRecords } = vi.hoisted(() => ({
  updateCharge: vi.fn(async (_variables: unknown): Promise<{ id: string } | void> => ({
    id: 'charge-1',
  })),
  regenerateLedgerRecords: vi.fn(async (_chargeIds: string[]) => []),
}));
vi.mock('../../../hooks/use-update-charge.js', () => ({
  useUpdateCharge: () => ({ updateCharge, fetching: false }),
}));
vi.mock('../../../hooks/use-regenerate-ledger-records.js', () => ({
  useRegenerateLedgerRecords: () => ({ regenerateLedgerRecords, fetching: false }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type MissingAccountTaxCategory = {
  currency: string;
  ownerId: string;
  nonTradable: boolean;
  account: { id: string; name: string };
};

function chargeData(
  errors: string[],
  missingSecuritiesTaxCategories: string[] = [],
  missingFinancialAccountTaxCategories: MissingAccountTaxCategory[] = [],
  exchangeRateGaps: ReturnType<typeof rateGap>[] = [],
  missingSecurityPrices: { year: number; count: number } | null = null,
  missingAdminContextTaxCategories: string[] = [],
  generalFeesSuggestion: { taxCategory: { id: string; name: string } } | null = null,
  warnings: string[] = [],
) {
  // fragment masking is type-only: the component reads the plain object
  return {
    id: 'charge-1',
    generalFeesSuggestion,
    errorsLedger: {
      exchangeRateGaps,
      validate: {
        errors,
        warnings,
        missingSecuritiesTaxCategories,
        missingFinancialAccountTaxCategories,
        missingSecurityPrices,
        missingAdminContextTaxCategories,
      },
    },
  } as never;
}

function rateGap(gapPercent: number, exceedsThreshold: boolean) {
  return {
    entity: { id: 'acme', name: 'Acme' },
    from: 'EUR',
    to: 'USD',
    fromAmount: 100,
    toAmount: 110,
    date: '2025-01-15',
    appliedRate: 1.1,
    officialRate: 1.05,
    gapPercent,
    exceedsThreshold,
    thresholdPercent: 2,
  };
}

describe('describeRateGap', () => {
  it('describes the settlement, both rates and the signed gap', () => {
    expect(describeRateGap(rateGap(4.7619, true))).toBe(
      'Acme: EUR 100.00 settled as USD 110.00 on 2025-01-15, at 1.1000 USD/EUR; official 1.0500 (+4.8%, over 2%)',
    );
  });
});

describe('ChargeErrors', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (data: never, onChange?: () => void) =>
    act(() =>
      root.render(
        <MemoryRouter>
          <ChargeErrors data={data} onChange={onChange} />
        </MemoryRouter>,
      ),
    );
  const buttons = () => Array.from(container.querySelectorAll('button')).map(b => b.textContent);

  it('renders nothing for a valid ledger', () => {
    render(chargeData([]));

    expect(container.innerHTML).toBe('');
  });

  it('shows a warning apart from the errors', () => {
    render(chargeData([], [], [], [], null, [], null, ['A smaller credit is booked']));

    expect(container.textContent).toBe('Warnings:A smaller credit is booked');
  });

  it('lists the ledger errors without quick-fixes when no configuration is missing', () => {
    render(chargeData(['Business "Acme" is unbalanced']));

    expect(container.textContent).toContain('Business "Acme" is unbalanced');
    expect(buttons()).toEqual([]);
  });

  it('offers to set each missing securities tax category', () => {
    render(
      chargeData(
        ['Missing securities tax category "Foreign dividend income"'],
        ['FOREIGN_DIVIDEND_INCOME', 'FOREIGN_DIVIDEND_WITHHOLDING_TAX'],
      ),
    );

    expect(buttons()).toEqual([
      'Set Foreign dividend income',
      'Set Foreign dividend withholding tax',
    ]);
  });

  it('offers to set each missing deferred tax category of a tax-loss year', () => {
    render(
      chargeData(
        [
          '2025 is a tax loss year: set deferredTaxAssetTaxCategory and deferredTaxExpensesTaxCategory in the admin context to book its deferred tax asset',
        ],
        [],
        [],
        [],
        null,
        ['DEFERRED_TAX_ASSET', 'DEFERRED_TAX_EXPENSES'],
      ),
    );

    expect(buttons()).toEqual(['Set Deferred taxes receivable', 'Set Deferred tax expenses']);
  });

  it('shows the error card for a missing admin context tax category alone', () => {
    render(chargeData([], [], [], [], null, ['DEFERRED_TAX_EXPENSES']));

    expect(container.textContent).toContain('Errors:');
    expect(buttons()).toEqual(['Set Deferred tax expenses']);
  });

  it("links to the account's settings to add each missing currency tax category", () => {
    render(
      chargeData(
        ['Financial account "Broker" (U1234567) is missing a tax category for USD'],
        [],
        [
          {
            currency: 'USD',
            ownerId: 'owner-1',
            nonTradable: false,
            account: { id: 'account-1', name: 'Broker' },
          },
        ],
      ),
    );

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map(link => link.textContent)).toEqual(['Set USD tax category for Broker']);
    expect(links[0].getAttribute('href')).toBe(
      '/businesses/owner-1?tab=accounts&editAccount=account-1&currencies=USD',
    );
  });

  it("links to the account's settings to set a missing Long-Term Investments tax category", () => {
    render(
      chargeData(
        ['Financial account "Broker" (U1234567) is missing a Long-Term Investments tax category for USD'],
        [],
        [
          {
            currency: 'USD',
            ownerId: 'owner-1',
            nonTradable: true,
            account: { id: 'account-1', name: 'Broker' },
          },
        ],
      ),
    );

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map(link => link.textContent)).toEqual([
      'Set USD Long-Term Investments tax category for Broker',
    ]);
    expect(links[0].getAttribute('href')).toBe(
      '/businesses/owner-1?tab=accounts&editAccount=account-1&currencies=USD',
    );
  });

  it('warns about an exchange rate far from the official one, even with no ledger errors', () => {
    render(chargeData([], [], [], [rateGap(4.7619, true)]));

    expect(container.textContent).toContain('Exchange rate far from the official rate');
    expect(container.textContent).toContain('(+4.8%, over 2%)');
  });

  it('stays empty for a rate within the threshold', () => {
    render(chargeData([], [], [], [rateGap(1.2, false)]));

    expect(container.innerHTML).toBe('');
  });

  it('links to the year-end prices screen of the year when securities prices are missing', () => {
    render(
      chargeData(
        ['10 units of "ACME" held on 2025-12-31: no price is set for 2025-12-31'],
        [],
        [],
        [],
        { year: 2025, count: 3 },
      ),
    );

    const link = container.querySelector<HTMLAnchorElement>('a[href*="year-end-prices"]');
    expect(link?.textContent).toBe('Set 3 missing 31/12/2025 prices');
    expect(link?.getAttribute('href')).toBe('/securities/year-end-prices?year=2025');
  });

  describe('general fees suggestion', () => {
    const generalFees = { taxCategory: { id: 'general-fees', name: 'General Fees' } };
    const feesOnly = () => chargeData([], [], [], [], null, [], generalFees);

    it('offers to book a fees-only charge as general fees, even with no ledger errors', () => {
      render(feesOnly());

      expect(container.textContent).toContain('Only fee transactions');
      expect(buttons()).toEqual(['Book as General Fees']);
    });

    it('sets the tax category and the COMMON type, regenerates the ledger and refetches', async () => {
      const onChange = vi.fn();
      render(feesOnly(), onChange);

      await act(async () => {
        container.querySelector('button')!.click();
      });

      expect(updateCharge).toHaveBeenCalledWith({
        chargeId: 'charge-1',
        fields: { type: 'COMMON', defaultTaxCategoryID: 'general-fees' },
      });
      expect(regenerateLedgerRecords).toHaveBeenCalledWith(['charge-1']);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('stops when the charge update fails', async () => {
      updateCharge.mockResolvedValueOnce(undefined);
      const onChange = vi.fn();
      render(feesOnly(), onChange);

      await act(async () => {
        container.querySelector('button')!.click();
      });

      expect(regenerateLedgerRecords).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
