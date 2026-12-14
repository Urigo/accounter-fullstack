import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinancialChargeEnum } from '@/hooks/use-generate-financial-charge.js';
import type { StepStatus } from '../../step-base.js';
import { Step04FinancialCharges } from '../index.js';

const { useQueryMock, generateFinancialChargeMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  generateFinancialChargeMock: vi.fn<(variables: unknown) => Promise<boolean>>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

vi.mock('@/hooks/use-generate-financial-charge.js', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-generate-financial-charge.js')>()),
  useGenerateFinancialCharge: () => ({
    fetching: false,
    generateFinancialCharge: generateFinancialChargeMock,
  }),
}));

vi.mock('../../approval-control.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../approval-control.js')>()),
  ApprovalControl: () => null,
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

type Charges = {
  revaluationCharge?: { id: string } | null;
  taxExpensesCharge?: { id: string } | null;
  securitiesFairValueCharge?: { id: string } | null;
  securitiesFairValueChargeRequired: boolean;
};

function render(charges: Charges) {
  useQueryMock.mockReturnValue([
    {
      data: {
        annualFinancialCharges: {
          id: '2024-12-31-financial-charges',
          revaluationCharge: null,
          taxExpensesCharge: null,
          depreciationCharge: null,
          recoveryReserveCharge: null,
          vacationReserveCharge: null,
          bankDepositsRevaluationCharge: null,
          securitiesFairValueCharge: null,
          ...charges,
        },
      },
      fetching: false,
      error: undefined,
    },
    vi.fn(),
  ]);
  const statuses: StepStatus[] = [];
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <Step04FinancialCharges
        id="4"
        title="Financial charges"
        year={2024}
        adminBusinessId="owner"
        manualData={undefined}
        onStatusChange={(_, status) => statuses.push(status)}
      />,
    ),
  );
  return { statuses, lastStatus: () => statuses.at(-1) };
}

function expand() {
  const toggle = [...container!.querySelectorAll('button')].find(button =>
    button.textContent?.includes('Financial charges'),
  );
  act(() => (toggle ?? container!.querySelector('button'))!.click());
}

function rowOf(label: string): HTMLElement {
  const row = [...container!.querySelectorAll<HTMLElement>('div.rounded-lg')].find(element =>
    element.textContent?.includes(label),
  );
  if (!row) {
    throw new Error(`No row "${label}"`);
  }
  return row;
}

const EXISTING_REQUIRED = {
  revaluationCharge: { id: 'revaluation' },
  taxExpensesCharge: { id: 'tax' },
};

describe('Step04FinancialCharges, securities fair value charge', () => {
  it('requires the charge once the business set up its fair value tax categories', () => {
    const { lastStatus } = render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: true });

    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf('Securities Fair Value Charge').textContent).toContain('Missing');
  });

  it('completes the step once the required fair value charge exists', () => {
    const { lastStatus } = render({
      ...EXISTING_REQUIRED,
      securitiesFairValueCharge: { id: 'fair-value' },
      securitiesFairValueChargeRequired: true,
    });

    expect(lastStatus()).toBe('completed');
    expand();
    expect(rowOf('Securities Fair Value Charge').textContent).toContain('Exists');
  });

  it('leaves the charge optional for a business without securities fair value', () => {
    const { lastStatus } = render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });

    expect(lastStatus()).toBe('completed');
    expand();
    expect(rowOf('Securities Fair Value Charge').textContent).toContain('Optional');
  });

  it('generates the charge for the year end', async () => {
    generateFinancialChargeMock.mockResolvedValue(true);
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: true });
    expand();

    const generate = [...rowOf('Securities Fair Value Charge').querySelectorAll('button')].find(
      button => button.textContent?.includes('Generate'),
    )!;
    await act(async () => generate.click());

    expect(generateFinancialChargeMock).toHaveBeenCalledWith({
      type: FinancialChargeEnum.SecuritiesFairValue,
      ownerId: 'owner',
      date: '2024-12-31',
    });
  });
});

describe('Step04FinancialCharges, charge descriptions', () => {
  it.each([
    ['Revaluation Charge', 'exchange revaluation tax category'],
    ['Tax Expenses Charge', 'A loss year books no tax'],
    ['Securities Fair Value Charge', 'Reverses every entry on 1/1'],
    ['Bank Deposits Revaluation Charge', 'foreign-currency bank deposits'],
    ['Depreciation Charge', 'accumulated depreciation tax category'],
    ['Recovery Reserve Charge', 'recovery day value'],
    ['Vacation Reserve Charge', 'unused vacation days'],
  ])('explains the logic of the %s', (label, logic) => {
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });
    expand();

    const row = rowOf(label);
    expect(row.querySelectorAll('li').length).toBeGreaterThan(0);
    expect(row.textContent).toContain(logic);
  });
});
