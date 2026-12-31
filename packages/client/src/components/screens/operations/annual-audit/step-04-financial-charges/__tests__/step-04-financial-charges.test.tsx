import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinancialChargeEnum } from '@/hooks/use-generate-financial-charge.js';
import {
  YearEndFinancialChargeKind,
  YearEndFinancialChargeStatus,
} from '../../../../../../gql/schema-types.js';
import type { StepStatus } from '../../step-base.js';
import { Step04FinancialCharges } from '../index.js';
import { yearEndInputLink, type YearEndInput } from '../year-end-inputs.js';

const { useQueryMock, generateFinancialChargeMock, assignMock, regenerateMock, approvalMock } =
  vi.hoisted(() => ({
    approvalMock: vi.fn(
      (_props: { completionNote?: string | null; completionBlockedReason?: string | null }) => null,
    ),
    useQueryMock: vi.fn(),
    generateFinancialChargeMock: vi.fn<(variables: unknown) => Promise<boolean>>(),
    assignMock: vi.fn<(variables: unknown) => Promise<{ id: string } | void>>(),
    regenerateMock: vi.fn(async (_chargeIds: string[]) => [] as unknown[] | void),
  }));

vi.mock('@/hooks/use-regenerate-ledger-records.js', () => ({
  useRegenerateLedgerRecords: () => ({ fetching: false, regenerateLedgerRecords: regenerateMock }),
}));

// The fair value alert reads its fragment: it gets the data itself
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

vi.mock('@/hooks/use-generate-financial-charge.js', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-generate-financial-charge.js')>()),
  useGenerateFinancialCharge: () => ({
    fetching: false,
    generateFinancialCharge: generateFinancialChargeMock,
  }),
}));

vi.mock('@/hooks/use-assign-year-end-financial-charge.js', () => ({
  useAssignYearEndFinancialCharge: () => ({
    fetching: false,
    assignYearEndFinancialCharge: assignMock,
  }),
}));

vi.mock('../../approval-control.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../approval-control.js')>()),
  ApprovalControl: approvalMock,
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

const FAIR_VALUE_QUERY = 'Step04FinancialChargesFairValueQuery';
const SLOTS_QUERY = 'Step04FinancialChargesSlotsQuery';
const INPUTS_QUERY = 'YearEndInputsQuery';

type Charges = {
  revaluationCharge?: { id: string } | null;
  taxExpensesCharge?: { id: string } | null;
  securitiesFairValueCharge?: { id: string } | null;
  depreciationCharge?: { id: string } | null;
  securitiesFairValueChargeRequired: boolean;
  unassignedCharges?: {
    id: string;
    kind: YearEndFinancialChargeKind;
    charges: { id: string; userDescription: string | null }[];
  }[];
};

type FairValueStatus = {
  id: string;
  chargeId: string;
  upToDate: boolean;
  estimate: boolean;
  final: boolean;
  addedSecurities: string[];
  removedSecurities: string[];
  changedSecurities: string[];
  otherChanges: boolean;
  missingPrices: { id: string; name: string; reason: string }[];
  issues: string[];
  locked: boolean;
};

const FINAL_STATUS: FairValueStatus = {
  id: 'fair-value-securities-fair-value-status',
  chargeId: 'fair-value',
  upToDate: true,
  estimate: false,
  final: true,
  addedSecurities: [],
  removedSecurities: [],
  changedSecurities: [],
  otherChanges: false,
  missingPrices: [],
  issues: [],
  locked: false,
};

/** Where a slot's ledger stands, as the slots query answers; a charge with none said is DONE */
type SlotCheck = {
  status: YearEndFinancialChargeStatus;
  locked?: boolean;
  differsByRoundingOnly?: boolean;
  generatedWithErrors?: boolean;
  failureReasons?: string[];
};
type SlotChecks = Partial<Record<YearEndFinancialChargeKind, SlotCheck>> & {
  /** the slots query is still running, or failed */
  fetching?: boolean;
  error?: string;
  /** it failed when asked again: the last answer is still there */
  keepsLastAnswer?: boolean;
};

const SLOT_CHARGE: Partial<Record<YearEndFinancialChargeKind, keyof Charges>> = {
  [YearEndFinancialChargeKind.Revaluation]: 'revaluationCharge',
  [YearEndFinancialChargeKind.TaxExpenses]: 'taxExpensesCharge',
  [YearEndFinancialChargeKind.Depreciation]: 'depreciationCharge',
};

/** What the fair value charge's own status query answers; by default, that the charge is final */
type FairValueCheck = { status?: FairValueStatus; error?: string };

/** What the inputs query answers; by default, that no charge needs anything */
type InputsCheck = {
  slots?: {
    kind: YearEndFinancialChargeKind;
    locked?: boolean;
    estimate?: boolean;
    inputs: YearEndInput[];
  }[];
  fetching?: boolean;
  error?: string;
};

/** The admin context the explanations read: only what a test sets, the rest unset */
type ExplanationsContext = {
  adminContext?: Record<string, unknown>;
  taxCategories?: { id: string; ownerId: string; name: string; revalueAtYearEnd: boolean }[];
};

function render(
  charges: Charges,
  context?: ExplanationsContext,
  fairValue: FairValueCheck = {},
  slotChecks: SlotChecks = {},
  inputsCheck: InputsCheck = {},
) {
  const inputsResult = [
    {
      data:
        inputsCheck.fetching || (inputsCheck.error && !inputsCheck.slots)
          ? undefined
          : {
              annualFinancialCharges: {
                id: '2024-12-31-financial-charges',
                slots: (inputsCheck.slots ?? []).map(slot => ({
                  id: `${slot.kind}-slot`,
                  locked: false,
                  estimate: false,
                  ...slot,
                })),
              },
            },
      fetching: !!inputsCheck.fetching,
      error: inputsCheck.error ? new Error(inputsCheck.error) : undefined,
    },
    vi.fn(),
  ];
  const slotsResult = [
    {
      data:
        slotChecks.fetching || (slotChecks.error && !slotChecks.keepsLastAnswer)
          ? undefined
          : {
              annualFinancialCharges: {
                id: '2024-12-31-financial-charges',
                slots: Object.entries(SLOT_CHARGE).map(([kind, key]) => {
                  const charge = (charges[key] as { id: string } | null | undefined) ?? null;
                  const check = slotChecks[kind as YearEndFinancialChargeKind];
                  return {
                    id: `${kind}-slot`,
                    kind,
                    charge,
                    status:
                      check?.status ??
                      (charge
                        ? YearEndFinancialChargeStatus.Done
                        : YearEndFinancialChargeStatus.Missing),
                    locked: check?.locked ?? false,
                    differsByRoundingOnly: check?.differsByRoundingOnly ?? false,
                    generatedWithErrors: check?.generatedWithErrors ?? false,
                    failureReasons: check?.failureReasons ?? [],
                  };
                }),
              },
            },
      fetching: !!slotChecks.fetching,
      error: slotChecks.error ? new Error(slotChecks.error) : undefined,
    },
    vi.fn(),
  ];
  const contextResult = [
    {
      data: context
        ? {
            adminContext: {
              id: 'owner',
              defaultLocalCurrency: 'ILS',
              securitiesContext: { id: 'owner-securities-context', taxCategories: [] },
              ...context.adminContext,
            },
          }
        : undefined,
      fetching: false,
      error: undefined,
    },
    vi.fn(),
  ];
  const taxCategoriesResult = [
    {
      data: context ? { taxCategories: context.taxCategories ?? [] } : undefined,
      fetching: false,
      error: undefined,
    },
    vi.fn(),
  ];
  const chargesResult = [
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
          unassignedCharges: [],
          ...charges,
        },
      },
      fetching: false,
      error: undefined,
    },
    vi.fn(),
  ];
  const fairValueResult = [
    {
      data: fairValue.error
        ? undefined
        : {
            annualFinancialCharges: {
              id: '2024-12-31-financial-charges',
              securitiesFairValueChargeStatus: charges.securitiesFairValueCharge
                ? (fairValue.status ?? FINAL_STATUS)
                : null,
            },
          },
      fetching: false,
      error: fairValue.error ? new Error(fairValue.error) : undefined,
    },
    vi.fn(),
  ];
  useQueryMock.mockImplementation(({ query }: { query: unknown }) => {
    if (query === FAIR_VALUE_QUERY) {
      return fairValueResult;
    }
    if (query === INPUTS_QUERY) {
      return inputsResult;
    }
    if (query === SLOTS_QUERY) {
      return slotsResult;
    }
    if (query === 'YearEndChargeExplanationsContextQuery') {
      return contextResult;
    }
    if (query === 'YearEndChargeExplanationsRevaluedQuery') {
      return taxCategoriesResult;
    }
    return chargesResult;
  });
  const statuses: StepStatus[] = [];
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      // the fair value charge warning links to the year-end prices screen
      <MemoryRouter>
        <Step04FinancialCharges
          id="4"
          title="Financial charges"
          year={2024}
          adminBusinessId="owner"
          savedSteps={undefined}
          onStatusChange={(_, status) => statuses.push(status)}
        />
      </MemoryRouter>,
    ),
  );
  return {
    statuses,
    lastStatus: () => statuses.at(-1),
    refetchCharges: chargesResult[1],
    refetchSlots: slotsResult[1],
    refetchInputs: inputsResult[1],
    refetchFairValueStatus: fairValueResult[1],
  };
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

/** Shows the details of a charge's row */
function openRow(label: string): HTMLElement {
  const row = rowOf(label);
  const toggle = row.querySelector<HTMLButtonElement>('button[aria-label^="Show how"]');
  if (!toggle) {
    throw new Error(`Row "${label}" has no details toggle`);
  }
  act(() => toggle.click());
  return rowOf(label);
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

  it('refreshes the charges when the charge exists afterwards, created or refused as existing', async () => {
    // the hook resolves true also when the server refused the charge as already existing
    generateFinancialChargeMock.mockResolvedValue(true);
    const { refetchCharges } = render({ securitiesFairValueChargeRequired: false });
    expand();

    const generate = [...rowOf('Recovery Reserve Charge').querySelectorAll('button')].find(button =>
      button.textContent?.includes('Generate'),
    )!;
    await act(async () => generate.click());

    expect(refetchCharges).toHaveBeenCalledTimes(1);
  });

  it('does not refresh after a failure', async () => {
    generateFinancialChargeMock.mockResolvedValue(false);
    const { refetchCharges } = render({ securitiesFairValueChargeRequired: false });
    expand();

    const generate = [...rowOf('Recovery Reserve Charge').querySelectorAll('button')].find(button =>
      button.textContent?.includes('Generate'),
    )!;
    await act(async () => generate.click());

    expect(refetchCharges).not.toHaveBeenCalled();
  });
});

describe('Step04FinancialCharges, charge descriptions', () => {
  it('shows every charge collapsed, its details hidden until its row is opened', () => {
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });
    expand();

    expect(container!.querySelectorAll('li')).toHaveLength(0);
    expect(rowOf('Tax Expenses Charge').textContent).not.toContain('A loss books no tax');

    const row = openRow('Tax Expenses Charge');
    expect(row.textContent).toContain('A loss books no tax');
    expect(rowOf('Depreciation Charge').querySelectorAll('li')).toHaveLength(0);

    act(() =>
      row.querySelector<HTMLButtonElement>('button[aria-label^="Hide how"]')!.click(),
    );
    expect(rowOf('Tax Expenses Charge').querySelectorAll('li')).toHaveLength(0);
  });

  it.each([
    ['Revaluation Charge', 'exchange revaluation tax category'],
    ['Tax Expenses Charge', 'A loss books no tax'],
    ['Securities Fair Value Charge', 'Reverses every entry on 1/1'],
    ['Bank Deposits Revaluation Charge', 'foreign-currency bank deposits'],
    ['Depreciation Charge', 'accumulated depreciation tax category'],
    ['Recovery Reserve Charge', 'recovery day value'],
    ['Vacation Reserve Charge', 'unused vacation days'],
  ])('explains the logic of the %s', (label, logic) => {
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });
    expand();

    const row = openRow(label);
    expect(row.querySelectorAll('li').length).toBeGreaterThan(0);
    expect(row.textContent).toContain(logic);
  });

  it('names the tax categories by their role while the admin context is unknown', () => {
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });
    expand();

    const row = openRow('Securities Fair Value Charge');
    expect(row.textContent).toContain('Fair value adjustment of marketable securities');
    expect(row.textContent).not.toContain('not set');
  });

  it('links the securities fair value tax categories by their names, and flags an unset one', () => {
    render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: true },
      {
        adminContext: {
          securitiesContext: {
            id: 'owner-securities-context',
            taxCategories: [
              {
                id: 'a',
                key: 'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
                taxCategory: { id: 'tc-adjustment', name: 'Securities revaluation' },
              },
              {
                id: 'g',
                key: 'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
                taxCategory: { id: 'tc-gain', name: 'Unrealized gains' },
              },
              { id: 'l', key: 'FOREIGN_SECURITIES_FAIR_VALUE_LOSS', taxCategory: null },
            ],
          },
        },
      },
    );
    expand();

    const row = openRow('Securities Fair Value Charge');
    const links = [...row.querySelectorAll('a')].map(link => [
      link.textContent,
      link.getAttribute('href'),
    ]);
    expect(links).toContainEqual(['Securities revaluation', '/tax-categories/tc-adjustment']);
    expect(links).toContainEqual(['Unrealized gains', '/tax-categories/tc-gain']);
    expect(row.textContent).toContain(
      'Unrealized loss from fair value of marketable securities (not set)',
    );
  });

  it("lists the business's own tax categories revalued at year end", () => {
    render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      {
        adminContext: {
          exchangeRateRevaluationTaxCategory: { id: 'tc-reval', name: 'Exchange differences' },
        },
        taxCategories: [
          { id: 'tc-1', ownerId: 'owner', name: 'Supplier credits', revalueAtYearEnd: true },
          { id: 'tc-2', ownerId: 'owner', name: 'Office rent', revalueAtYearEnd: false },
          { id: 'tc-3', ownerId: 'other', name: 'Other credits', revalueAtYearEnd: true },
        ],
      },
    );
    expand();

    const row = openRow('Revaluation Charge');
    expect(row.textContent).toContain('Exchange differences');
    expect(row.textContent).toContain('Supplier credits');
    expect(row.textContent).not.toContain('Office rent');
    expect(row.textContent).not.toContain('Other credits');
  });
});

describe('Step04FinancialCharges, charges waiting to be assigned to a slot', () => {
  const TWO_TAX_CHARGES = {
    id: '2024-12-31-financial-charges-taxExpenses',
    kind: YearEndFinancialChargeKind.TaxExpenses,
    charges: [
      { id: 'tax-1', userDescription: 'Tax expenses charge for 2024' },
      { id: 'tax-2', userDescription: 'Tax expenses charge for 2024 (copy)' },
    ],
  };

  it('lists each charge with a link and an Assign button, instead of offering to generate one', () => {
    render({
      revaluationCharge: { id: 'revaluation' },
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [TWO_TAX_CHARGES],
    });
    expand();

    const row = rowOf('Tax Expenses Charge');
    expect(row.textContent).toContain('Not assigned');
    expect(row.textContent).toContain("2 charges look like the year's charge");
    expect(row.textContent).toContain('Tax expenses charge for 2024 (copy)');
    const links = [...row.querySelectorAll('a')].map(link => link.getAttribute('href'));
    expect(links).toEqual(['/charges/tax-1', '/charges/tax-2']);
    const buttons = [...row.querySelectorAll('button')].map(button => button.textContent);
    expect(buttons.filter(text => text === 'Assign')).toHaveLength(2);
    expect(buttons.some(text => text?.includes('Generate'))).toBe(false);
  });

  it('assigns the chosen charge to the slot for the year end, then refreshes', async () => {
    assignMock.mockResolvedValue({ id: 'tax-2' });
    const { refetchCharges } = render({
      revaluationCharge: { id: 'revaluation' },
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [TWO_TAX_CHARGES],
    });
    expand();

    const assign = [...rowOf('Tax Expenses Charge').querySelectorAll('button')].filter(
      button => button.textContent === 'Assign',
    )[1]!;
    await act(async () => assign.click());

    expect(assignMock).toHaveBeenCalledWith({
      chargeId: 'tax-2',
      kind: YearEndFinancialChargeKind.TaxExpenses,
      date: '2024-12-31',
    });
    expect(refetchCharges).toHaveBeenCalledTimes(1);
  });

  it('does not refresh when the assignment was refused', async () => {
    assignMock.mockResolvedValue(undefined);
    const { refetchCharges } = render({
      revaluationCharge: { id: 'revaluation' },
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [TWO_TAX_CHARGES],
    });
    expand();

    const assign = [...rowOf('Tax Expenses Charge').querySelectorAll('button')].find(
      button => button.textContent === 'Assign',
    )!;
    await act(async () => assign.click());

    expect(refetchCharges).not.toHaveBeenCalled();
  });

  it('does not count a required slot with a charge waiting to be assigned as done', () => {
    const { lastStatus } = render({
      revaluationCharge: { id: 'revaluation' },
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [{ ...TWO_TAX_CHARGES, charges: [TWO_TAX_CHARGES.charges[0]!] }],
    });

    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf('Tax Expenses Charge').textContent).toContain('is not assigned to the slot');
  });

  it('does not complete the step while an optional slot has a charge waiting to be assigned', () => {
    const { lastStatus } = render({
      ...EXISTING_REQUIRED,
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [
        {
          id: '2024-12-31-financial-charges-depreciation',
          kind: YearEndFinancialChargeKind.Depreciation,
          charges: [{ id: 'dep-1', userDescription: 'Depreciation charge for 2024' }],
        },
      ],
    });

    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf('Depreciation Charge').textContent).toContain('Not assigned');
  });
});

describe('Step04FinancialCharges, duplicates of a slot that has its charge', () => {
  const DUPLICATE = {
    id: '2024-12-31-financial-charges-taxExpenses',
    kind: YearEndFinancialChargeKind.TaxExpenses,
    charges: [{ id: 'tax-copy', userDescription: 'Tax expenses charge for 2024 (copy)' }],
  };

  it('keeps the registered charge, lists the duplicate to delete, and offers no Assign', () => {
    render({
      ...EXISTING_REQUIRED,
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [DUPLICATE],
    });
    expand();

    const row = rowOf('Tax Expenses Charge');
    expect(row.textContent).toContain('Duplicates');
    expect(row.textContent).toContain("Another charge books this year's tax expenses charge too");
    const links = [...row.querySelectorAll('a')].map(link => link.getAttribute('href'));
    expect(links).toEqual(['/charges/tax', '/charges/tax-copy']);
    const buttons = [...row.querySelectorAll('button')].map(button => button.textContent);
    expect(buttons).not.toContain('Assign');
    expect(buttons.some(text => text?.includes('Generate'))).toBe(false);
  });

  it('does not complete the step while a duplicate remains', () => {
    const { lastStatus } = render({
      ...EXISTING_REQUIRED,
      securitiesFairValueChargeRequired: false,
      unassignedCharges: [DUPLICATE],
    });

    expect(lastStatus()).toBe('in-progress');
  });
});

describe('Step04FinancialCharges, a booked fair value charge checked against the current data', () => {
  const WITH_FAIR_VALUE = {
    revaluationCharge: { id: 'revaluation' },
    taxExpensesCharge: { id: 'tax' },
    securitiesFairValueCharge: { id: 'fair-value' },
    securitiesFairValueChargeRequired: true,
  };

  it('checks the charge in a query of its own, without the error toast, only once it exists', () => {
    render({ ...WITH_FAIR_VALUE, securitiesFairValueCharge: null });
    const call = useQueryMock.mock.calls.find(
      ([options]) => options.query === FAIR_VALUE_QUERY,
    )![0];
    expect(call.pause).toBe(true);
    expect(call.quiet).toBe(true);
  });

  it('completes the step when the charge is final', () => {
    const { lastStatus } = render(WITH_FAIR_VALUE);

    expect(lastStatus()).toBe('completed');
    expand();
    expect(rowOf('Securities Fair Value Charge').textContent).toContain('Exists');
    expect(container!.textContent).not.toContain('out of date');
  });

  it('reads the check again, and claims nothing, when it is about another charge', () => {
    const { lastStatus, refetchFairValueStatus } = render(WITH_FAIR_VALUE, undefined, {
      status: { ...FINAL_STATUS, chargeId: 'deleted-fair-value' },
    });

    expect(refetchFairValueStatus).toHaveBeenCalledTimes(1);
    expect(lastStatus()).toBe('loading');
  });

  it('reports an out-of-date charge instead of done, says what changed, and regenerates it', async () => {
    const { lastStatus, refetchCharges, refetchFairValueStatus } = render(
      WITH_FAIR_VALUE,
      undefined,
      {
        status: {
          ...FINAL_STATUS,
          upToDate: false,
          final: false,
          addedSecurities: ['Beta Bond'],
          changedSecurities: ['Alpha Fund'],
        },
      },
    );

    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Securities Fair Value Charge');
    expect(row.textContent).toContain('Out of date');
    expect(row.textContent).toContain('The 2024 securities fair value charge is out of date');
    expect(row.textContent).toContain('Not booked yet: Beta Bond');
    expect(row.textContent).toContain('Booked at another price, units or cost: Alpha Fund');

    const regenerate = [...row.querySelectorAll('button')].find(
      button => button.textContent === 'Regenerate the charge',
    )!;
    await act(async () => regenerate.click());
    expect(regenerateMock).toHaveBeenCalledWith(['fair-value']);
    // only the check is read again, not every charge
    expect(refetchFairValueStatus).toHaveBeenCalledTimes(1);
    expect(refetchCharges).not.toHaveBeenCalled();
  });

  it('keeps the step from done while a holding has no 31/12 price, and names it', () => {
    const { lastStatus } = render(WITH_FAIR_VALUE, undefined, {
      status: {
        ...FINAL_STATUS,
        final: false,
        missingPrices: [
          { id: 'beta', name: 'Beta Bond', reason: 'the bank keeps no price history' },
        ],
      },
    });

    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Securities Fair Value Charge');
    expect(row.textContent).toContain('Incomplete');
    expect(row.textContent).toContain('Beta Bond: the bank keeps no price history');
    expect(row.textContent).toContain('Set the 2024 year-end prices');
    // up to date: nothing to regenerate
    expect(row.textContent).not.toContain('Regenerate the charge');
  });

  it('keeps the step from done while the charge is an estimate, and says so', () => {
    const { lastStatus } = render(WITH_FAIR_VALUE, undefined, {
      status: { ...FINAL_STATUS, estimate: true, final: false },
    });
    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(container!.textContent).toContain('It is an estimate: 2024 has not ended');
  });

  it('offers no regeneration once the year is locked', () => {
    render(WITH_FAIR_VALUE, undefined, {
      status: { ...FINAL_STATUS, upToDate: false, final: false, locked: true },
    });
    expand();

    const row = rowOf('Securities Fair Value Charge');
    expect(row.textContent).toContain('The year is locked');
    expect(row.textContent).not.toContain('Regenerate the charge');
    // as the other charges of a locked year that differ: said on the row and in the approval note
    expect(row.textContent).toContain('Differs from the locked ledger');
    expect(approvalMock.mock.calls.at(-1)?.[0].completionNote).toBe(
      'The locked ledger differs from a fresh generation of: Securities Fair Value Charge.',
    );
  });

  it('keeps the other charges when the check fails, and offers to check again', () => {
    const { lastStatus, refetchFairValueStatus } = render(WITH_FAIR_VALUE, undefined, {
      error: 'measuring failed',
    });

    // not blocked: only the fair value charge is not known to be final
    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf('Revaluation Charge').textContent).toContain('Up to date');
    const row = rowOf('Securities Fair Value Charge');
    expect(row.textContent).toContain('Incomplete');
    expect(row.textContent).toContain(
      'Could not check whether the securities fair value charge is up to date: measuring failed',
    );
    const checkAgain = [...row.querySelectorAll('button')].find(
      button => button.textContent === 'Check again',
    )!;
    act(() => checkAgain.click());
    expect(refetchFairValueStatus).toHaveBeenCalledTimes(1);
  });
});

describe('Step04FinancialCharges, a charge is done by its ledger', () => {
  const buttonsOf = (label: string) =>
    [...rowOf(label).querySelectorAll('button, a')].map(element => element.textContent?.trim());

  it('asks for the ledger status of every slot but the securities fair value', () => {
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });

    const call = useQueryMock.mock.calls.find(
      ([options]) => options.query === SLOTS_QUERY,
    )?.[0];
    expect(call.variables).toMatchObject({ ownerId: 'owner', year: '2024-12-31' });
    expect(call.variables.kinds).toHaveLength(6);
    expect(call.variables.kinds).not.toContain(YearEndFinancialChargeKind.SecuritiesFairValue);
  });

  it('completes the step when the ledger of every existing charge is up to date', () => {
    const { lastStatus } = render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });

    expect(lastStatus()).toBe('completed');
    expand();
    expect(rowOf('Tax Expenses Charge').textContent).toContain('Up to date');
    expect(buttonsOf('Tax Expenses Charge')).not.toContain('Regenerate');
  });

  it('keeps the step loading while the ledgers are being checked', () => {
    const { lastStatus } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { fetching: true },
    );

    expect(lastStatus()).toBe('loading');
  });

  it('does not count a required charge whose ledger is out of date, and offers to regenerate it', async () => {
    regenerateMock.mockResolvedValue([{ __typename: 'Ledger' }]);
    const { lastStatus, refetchSlots } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { [YearEndFinancialChargeKind.TaxExpenses]: { status: YearEndFinancialChargeStatus.Stale } },
    );

    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Tax Expenses Charge');
    expect(row.textContent).toContain('Out of date');
    const regenerate = [...row.querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Regenerate',
    )!;
    await act(async () => regenerate.click());

    expect(regenerateMock).toHaveBeenCalledWith(['tax']);
    // every slot is read again: one charge's ledger feeds the others'
    expect(refetchSlots).toHaveBeenCalledTimes(1);
  });

  it('does not read the slots again when the regeneration failed', async () => {
    regenerateMock.mockResolvedValue(undefined);
    const { refetchSlots } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { [YearEndFinancialChargeKind.TaxExpenses]: { status: YearEndFinancialChargeStatus.Stale } },
    );
    expand();

    const regenerate = [...rowOf('Tax Expenses Charge').querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Regenerate',
    )!;
    await act(async () => regenerate.click());

    expect(refetchSlots).not.toHaveBeenCalled();
  });

  it('shows a locked year whose ledger differs as such, and does not offer to regenerate it', () => {
    const { lastStatus } = render(
      {
        ...EXISTING_REQUIRED,
        depreciationCharge: { id: 'depreciation' },
        securitiesFairValueChargeRequired: false,
      },
      undefined,
      {},
      {
        [YearEndFinancialChargeKind.Depreciation]: {
          status: YearEndFinancialChargeStatus.Stale,
          locked: true,
        },
      },
    );

    // not done until an accountant approves the step
    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Depreciation Charge');
    expect(row.textContent).toContain('Differs from the locked ledger');
    expect(row.textContent).toContain('day after the lock date');
    expect(buttonsOf('Depreciation Charge')).not.toContain('Regenerate');
    expect(buttonsOf('Depreciation Charge')).toContain('View');
    expect(regenerateMock).not.toHaveBeenCalled();
    // the approval that accepts the year records the difference
    expect(approvalMock.mock.calls.at(-1)?.[0].completionNote).toBe(
      'The locked ledger differs from a fresh generation of: Depreciation Charge.',
    );
  });

  it('takes a locked ledger that differs by rounding only as done, and says so', () => {
    const { lastStatus } = render(
      {
        ...EXISTING_REQUIRED,
        depreciationCharge: { id: 'depreciation' },
        securitiesFairValueChargeRequired: false,
      },
      undefined,
      {},
      {
        [YearEndFinancialChargeKind.Depreciation]: {
          status: YearEndFinancialChargeStatus.Done,
          locked: true,
          differsByRoundingOnly: true,
        },
      },
    );

    expect(lastStatus()).toBe('completed');
    expand();
    const row = rowOf('Depreciation Charge');
    expect(row.textContent).toContain('Up to date');
    expect(row.textContent).toContain('The locked ledger differs by rounding only.');
    expect(row.textContent).not.toContain('Differs from the locked ledger');
    expect(buttonsOf('Depreciation Charge')).not.toContain('Regenerate');
    // nothing to approve, so nothing for an approval to record
    expect(approvalMock.mock.calls.at(-1)?.[0].completionNote).toBeNull();
    // the other done rows carry no such note
    expect(rowOf('Tax Expenses Charge').textContent).not.toContain('rounding');
  });

  it('gives the approval no note when no locked ledger differs', () => {
    render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { [YearEndFinancialChargeKind.TaxExpenses]: { status: YearEndFinancialChargeStatus.Stale } },
    );
    expand();

    expect(approvalMock.mock.calls.at(-1)?.[0].completionNote).toBeNull();
  });

  it('shows why a ledger failed to generate', () => {
    const { lastStatus } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      {
        [YearEndFinancialChargeKind.Revaluation]: {
          status: YearEndFinancialChargeStatus.Failed,
          failureReasons: ['Failed to get accounts transaction-based balance'],
        },
      },
    );

    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Revaluation Charge');
    expect(row.textContent).toContain('Failed');
    expect(row.textContent).toContain('Failed to get accounts transaction-based balance');
    expect(buttonsOf('Revaluation Charge')).toContain('Regenerate');
  });

  it('does not offer to regenerate a failed charge of a locked year', () => {
    render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      {
        [YearEndFinancialChargeKind.Revaluation]: {
          status: YearEndFinancialChargeStatus.Failed,
          locked: true,
          failureReasons: ['Failed to get accounts transaction-based balance'],
        },
      },
    );
    expand();

    expect(buttonsOf('Revaluation Charge')).not.toContain('Regenerate');
    // why not, and what an approval of the year as reported will record
    expect(rowOf('Revaluation Charge').textContent).toContain(
      'The year is locked, so the ledger of this charge is not regenerated from here.',
    );
    expect(approvalMock.mock.calls.at(-1)?.[0].completionNote).toBe(
      'A fresh generation of the locked ledger fails or reports errors for: Revaluation Charge.',
    );
  });

  it('tells a ledger that was generated with errors from one that was not generated', () => {
    const { lastStatus } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      {
        [YearEndFinancialChargeKind.TaxExpenses]: {
          status: YearEndFinancialChargeStatus.Failed,
          generatedWithErrors: true,
          failureReasons: ['Deposit "Harbor Savings": an unexpected error'],
        },
      },
    );

    // incomplete, so not done
    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Tax Expenses Charge');
    expect(row.textContent).toContain('Generated with errors');
    expect(row.textContent).toContain('is generated with errors, so it is incomplete:');
    expect(row.textContent).not.toContain('could not be generated');
    expect(row.textContent).toContain('Deposit "Harbor Savings": an unexpected error');
    expect(buttonsOf('Tax Expenses Charge')).toContain('Regenerate');
  });

  it('does not let the step be approved as done while the charges are being checked', () => {
    render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { fetching: true },
    );
    expand();

    expect(approvalMock.mock.calls.at(-1)?.[0].completionBlockedReason).toContain(
      'The charges are still being checked',
    );
  });

  it('lets the step be approved once the charges are checked', () => {
    render({ ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false });
    expand();

    expect(approvalMock.mock.calls.at(-1)?.[0].completionBlockedReason).toBeNull();
  });

  it('keeps the step open for an optional charge that exists and is out of date', () => {
    const { lastStatus } = render(
      {
        ...EXISTING_REQUIRED,
        depreciationCharge: { id: 'depreciation' },
        securitiesFairValueChargeRequired: false,
      },
      undefined,
      {},
      { [YearEndFinancialChargeKind.Depreciation]: { status: YearEndFinancialChargeStatus.Stale } },
    );

    expect(lastStatus()).toBe('in-progress');
    expand();
    // the tax expenses are computed from the other charges' ledgers
    expect(rowOf('Tax Expenses Charge').textContent).toContain('checked again once they are up to date');
  });

  it('does not take a charge as done when its ledger could not be checked', () => {
    const { lastStatus, refetchSlots } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { error: 'Network unreachable' },
    );

    expect(lastStatus()).toBe('in-progress');
    expand();
    const row = rowOf('Tax Expenses Charge');
    expect(row.textContent).toContain('Not checked');
    expect(row.textContent).toContain('Network unreachable');
    const again = [...row.querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Check again',
    )!;
    act(() => again.click());
    expect(refetchSlots).toHaveBeenCalled();
  });

  it('does not take the last answer for the ledgers once checking them again failed', () => {
    const { lastStatus } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      { error: 'Network unreachable', keepsLastAnswer: true },
    );

    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf('Tax Expenses Charge').textContent).toContain('Not checked');
  });

  it('does not take a charge as done when it was not compared', () => {
    const { lastStatus } = render(
      { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false },
      undefined,
      {},
      {
        [YearEndFinancialChargeKind.TaxExpenses]: {
          status: YearEndFinancialChargeStatus.NotChecked,
        },
      },
    );

    expect(lastStatus()).toBe('in-progress');
  });
});

describe('Step04FinancialCharges, what the charges are computed from', () => {
  function input(overrides: Partial<YearEndInput> = {}): YearEndInput {
    return {
      id: 'balance-e1',
      kind: 'VACATION_BALANCE',
      required: true,
      subject: 'Zebulon Quill',
      subjectId: 'e1',
      state: 'MISSING',
      issue: 'No balance is recorded',
      ...overrides,
    } as YearEndInput;
  }
  const PRESENT = { state: 'PRESENT', issue: null } as Partial<YearEndInput>;
  const vacation = (
    inputs: YearEndInput[],
    slot: { locked?: boolean } = {},
  ): InputsCheck => ({
    slots: [{ kind: YearEndFinancialChargeKind.VacationReserve, inputs, ...slot }],
  });
  const LABEL = 'Vacation Reserve';
  const generateButton = () =>
    [...rowOf(LABEL).querySelectorAll('button')].find(button =>
      button.textContent?.includes('Generate'),
    )!;
  const DONE = { ...EXISTING_REQUIRED, securitiesFairValueChargeRequired: false };

  it('names what is missing with a link to enter it, and does not offer to generate', () => {
    render(DONE, undefined, {}, {}, vacation([input()]));
    expand();
    const row = rowOf(LABEL);
    expect(row.textContent).toContain(
      'December vacation balance, Zebulon Quill: No balance is recorded',
    );
    expect(row.querySelector('a[href="/workers/e1?tab=leave"]')).not.toBeNull();
    expect(generateButton().disabled).toBe(true);
  });

  it('is as before when every input is there, and lists them in the details', () => {
    const { lastStatus } = render(DONE, undefined, {}, {}, vacation([input(PRESENT)]));
    expect(lastStatus()).toBe('completed');
    expand();
    expect(rowOf(LABEL).textContent).not.toContain('Zebulon Quill');
    expect(generateButton().disabled).toBe(false);
    const details = openRow(LABEL);
    expect(details.textContent).toContain('What this charge needs');
    expect(details.querySelector('[aria-label="Present"]')).not.toBeNull();
  });

  it('points out an input that is not required, and still offers to generate', () => {
    render(DONE, undefined, {}, {}, vacation([input({ required: false })]));
    expand();
    expect(rowOf(LABEL).textContent).toContain('Worth checking before generating');
    expect(generateButton().disabled).toBe(false);
  });

  it('keeps the step open for a charge that exists without a required input', () => {
    const revaluation = (locked: boolean): InputsCheck => ({
      slots: [
        {
          kind: YearEndFinancialChargeKind.Revaluation,
          locked,
          inputs: [input({ kind: 'EXCHANGE_RATE', subject: 'USD', subjectId: null })],
        },
      ],
    });
    const open = render(DONE, undefined, {}, {}, revaluation(false));
    expect(open.lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf('Revaluation Charge').textContent).toContain('Inputs missing');
    act(() => root!.unmount());
    container!.remove();

    // a locked year stays as it was reported
    expect(render(DONE, undefined, {}, {}, revaluation(true)).lastStatus()).toBe('completed');
  });

  it('still offers to regenerate a charge that exists without a required input', () => {
    render(
      DONE,
      undefined,
      {},
      { [YearEndFinancialChargeKind.Revaluation]: { status: YearEndFinancialChargeStatus.Stale } },
      {
        slots: [
          {
            kind: YearEndFinancialChargeKind.Revaluation,
            inputs: [input({ kind: 'EXCHANGE_RATE', subject: 'USD', subjectId: null })],
          },
        ],
      },
    );
    expand();
    const row = rowOf('Revaluation Charge');
    expect(row.textContent).toContain(
      'The charge exists, but data it is computed from is missing:',
    );
    expect(row.textContent).not.toContain('cannot be generated');
    const regenerate = [...row.querySelectorAll('button')].find(
      button => button.textContent === 'Regenerate',
    )!;
    expect(regenerate.disabled).toBe(false);
  });

  it('offers an estimate before the year ends, saying what it is made of, and stays open', () => {
    const estimated = input({
      kind: 'EXCHANGE_RATE',
      subject: 'USD',
      subjectId: null,
      state: 'ESTIMATED',
      issue: 'There is no USD exchange rate for 2024-12-31 yet: the one of 2024-08-15 is used',
    });
    const { lastStatus } = render(DONE, undefined, {}, {}, {
      slots: [
        { kind: YearEndFinancialChargeKind.Revaluation, estimate: true, inputs: [estimated] },
        {
          kind: YearEndFinancialChargeKind.VacationReserve,
          estimate: true,
          inputs: [{ ...estimated, id: 'balance-e1', kind: 'VACATION_BALANCE' } as YearEndInput],
        },
      ],
    });
    // the revaluation charge exists and its ledger is up to date
    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(approvalMock.mock.lastCall![0].completionNote).toContain('Revaluation Charge');
    expect(container!.textContent).toContain('2024 has not ended');
    const row = rowOf('Revaluation Charge');
    expect(row.textContent).toContain('Estimate');
    expect(row.textContent).toContain('the one of 2024-08-15 is used');
    expect(row.textContent).not.toContain('Inputs missing');
    expect(generateButton().disabled).toBe(false);
    expect(openRow('Revaluation Charge').querySelector('[aria-label="Estimated"]')).not.toBeNull();
  });

  it('does not hold the step back for an optional charge that does not exist', () => {
    expect(render(DONE, undefined, {}, {}, vacation([input()])).lastStatus()).toBe('completed');
  });

  it('shows five missing inputs, and all of them in the details', () => {
    const inputs = Array.from({ length: 7 }, (_, index) =>
      input({ id: `balance-${index}`, subject: `Worker ${index}`, subjectId: `e${index}` }),
    );
    render(DONE, undefined, {}, {}, vacation(inputs));
    expand();
    expect(rowOf(LABEL).textContent).toContain('And 2 more');
    expect(rowOf(LABEL).textContent).not.toContain('Worker 6');
    expect(openRow(LABEL).textContent).toContain('Worker 6');
  });

  it('does not complete the step before the inputs are checked, or when the check fails', () => {
    expect(render(DONE, undefined, {}, {}, { fetching: true }).lastStatus()).toBe('loading');
    act(() => root!.unmount());
    container!.remove();

    const failed = render(DONE, undefined, {}, {}, { error: 'no network' });
    expect(failed.lastStatus()).toBe('in-progress');
    expand();
    expect(container!.textContent).toContain(
      'Could not check what the charges are computed from: no network',
    );
    const again = [...container!.querySelectorAll('button')].find(
      button => button.textContent === 'Check again',
    );
    act(() => again!.click());
    expect(failed.refetchInputs).toHaveBeenCalled();
  });

  it('does not go by the last answer when checking the inputs again failed', () => {
    const { lastStatus } = render(DONE, undefined, {}, {}, {
      ...vacation([input()]),
      error: 'no network',
    });
    expect(lastStatus()).toBe('in-progress');
    expand();
    expect(rowOf(LABEL).textContent).not.toContain('Zebulon Quill');
    expect(generateButton().disabled).toBe(false);
  });

  it('reads the inputs again after a generation the server refused', async () => {
    generateFinancialChargeMock.mockResolvedValue(false);
    const { refetchInputs, refetchCharges } = render(DONE, undefined, {}, {}, vacation([]));
    expand();
    await act(async () => generateButton().click());
    expect(refetchInputs).toHaveBeenCalled();
    expect(refetchCharges).not.toHaveBeenCalled();
  });

  it('links each input to its screen', () => {
    const href = (kind: YearEndInput['kind'], subjectId: string | null = null) =>
      yearEndInputLink({ kind, subjectId }, 2024)?.href ?? null;
    expect(href('SECURITY_PRICE', 's1')).toBe('/securities/year-end-prices?year=2024');
    expect(href('SECURITY_COST', 's1')).toBe('/businesses/s1');
    expect(href('DECEMBER_WAGE', 'e1')).toBe('/salaries');
    expect(href('DECEMBER_SALARY', 'e1')).toBe('/salaries');
    expect(href('ASSET_REGISTER')).toBe('/reports/depreciation');
    expect(href('EXCHANGE_RATE')).toBeNull();
    expect(href('CORPORATE_TAX_RATE')).toBeNull();
  });
});
