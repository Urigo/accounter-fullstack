import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FinancialChargeEnum,
  getFinancialChargeAlreadyExists,
  getSecuritiesSettingsMissing,
  useGenerateFinancialCharge,
} from '../use-generate-financial-charge.js';

const { toastMock, useMutationMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  }),
  useMutationMock: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('../../relay/use-mutation.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useMutation: useMutationMock,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Hook = ReturnType<typeof useGenerateFinancialCharge>;

/** Renders the hook with `mutate` behind every one of its `useMutation` calls. */
async function renderHook(mutate: ReturnType<typeof vi.fn>): Promise<() => Hook> {
  useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
  let latest: Hook | null = null;
  function Harness(): null {
    latest = useGenerateFinancialCharge();
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    createRoot(container).render(React.createElement(Harness));
  });
  return () => latest!;
}

/** A successful result for whichever `generate*Charge` field the hook reads. */
const anyChargeResult = {
  data: new Proxy({}, { get: () => ({ id: 'charge-1' }) }),
};

// The guard is module-level and keyed by variables, so every test uses its own owner id.
describe('useGenerateFinancialCharge dedupe', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('generates one charge for a repeated call with the same type and variables', async () => {
    const mutate = vi.fn().mockResolvedValue(anyChargeResult);
    const hook = await renderHook(mutate);
    const variables = { ownerId: 'owner-1', date: '2026-10-31' as const };

    let second: boolean | undefined;
    await act(async () => {
      await hook().generateFinancialCharge({ type: FinancialChargeEnum.Revaluation, ...variables });
      second = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.Revaluation,
        ...variables,
      });
    });

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(second).toBe(false);
    expect(toastMock.warning).toHaveBeenCalledWith(
      'Duplicate request blocked',
      expect.objectContaining({ id: 'generateFinancialCharge-Revaluation-duplicate' }),
    );
  });

  it('does not block a different charge type with the same variables', async () => {
    const mutate = vi.fn().mockResolvedValue(anyChargeResult);
    const hook = await renderHook(mutate);
    const variables = { ownerId: 'owner-2', date: '2026-10-31' as const };

    await act(async () => {
      await hook().generateFinancialCharge({ type: FinancialChargeEnum.Revaluation, ...variables });
      await hook().generateFinancialCharge({ type: FinancialChargeEnum.Depreciation, ...variables });
    });

    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('keeps the guard after a failure, since the charge may have been created', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const mutate = vi.fn().mockRejectedValue(new Error('offline'));
    const hook = await renderHook(mutate);
    const variables = { ownerId: 'owner-3', date: '2026-10-31' as const };

    await act(async () => {
      await hook().generateFinancialCharge({ type: FinancialChargeEnum.TaxExpenses, ...variables });
      await hook().generateFinancialCharge({ type: FinancialChargeEnum.TaxExpenses, ...variables });
    });

    expect(mutate).toHaveBeenCalledTimes(1);
  });
});

describe('useGenerateFinancialCharge missing securities settings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const settingsMissingResult = (ownerId: string) => ({
    error: {
      graphQLErrors: [
        {
          message: 'Choose the fair value tax categories in the Securities settings.',
          extensions: {
            code: 'SECURITIES_SETTINGS_MISSING',
            ownerId,
            missingTaxCategories: ['FOREIGN_SECURITIES_FAIR_VALUE_GAIN'],
          },
        },
      ],
    },
  });

  it('explains the rejection with a link to the settings, and lets it be retried at once', async () => {
    const ownerId = 'owner-4';
    const mutate = vi
      .fn()
      .mockResolvedValueOnce(settingsMissingResult(ownerId))
      .mockResolvedValueOnce(anyChargeResult);
    const hook = await renderHook(mutate);
    const variables = { ownerId, date: '2026-12-31' as const };

    let first: boolean | undefined;
    let second: boolean | undefined;
    await act(async () => {
      first = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.SecuritiesFairValue,
        ...variables,
      });
      second = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.SecuritiesFairValue,
        ...variables,
      });
    });

    expect(first).toBe(false);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    const [title, options] = toastMock.error.mock.calls[0] as [
      string,
      { description: string; action: { label: string; onClick: () => void } },
    ];
    expect(title).toBe('Securities settings needed');
    expect(options.description).toBe(
      'Choose the fair value tax categories in the Securities settings.',
    );
    expect(options.action.label).toBe('Open settings');
    const openMock = vi.spyOn(window, 'open').mockImplementation(() => null);
    options.action.onClick();
    expect(openMock).toHaveBeenCalledWith(`/businesses/${ownerId}?tab=admin`, '_blank', 'noopener');
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(second).toBe(true);
  });
});

describe('getSecuritiesSettingsMissing', () => {
  it('ignores other errors, and one without an owner', () => {
    expect(getSecuritiesSettingsMissing({ error: undefined })).toBeNull();
    expect(
      getSecuritiesSettingsMissing({
        error: { graphQLErrors: [{ message: 'locked', extensions: {} }] } as never,
      }),
    ).toBeNull();
    expect(
      getSecuritiesSettingsMissing({
        error: {
          graphQLErrors: [{ message: 'x', extensions: { code: 'SECURITIES_SETTINGS_MISSING' } }],
        } as never,
      }),
    ).toBeNull();
  });
});

describe('useGenerateFinancialCharge charge that already exists', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const alreadyExistsResult = (chargeId: string) => ({
    error: {
      graphQLErrors: [
        {
          message: `Recovery reserve charge for 2026 already exists (charge ID="${chargeId}")`,
          extensions: {
            code: 'FINANCIAL_CHARGE_ALREADY_EXISTS',
            kind: 'recoveryReserve',
            chargeId,
          },
        },
      ],
    },
  });

  it('explains the rejection with a link to the existing charge, and asks for a refresh', async () => {
    const chargeId = 'existing-charge';
    const mutate = vi
      .fn()
      .mockResolvedValueOnce(alreadyExistsResult(chargeId))
      .mockResolvedValueOnce(alreadyExistsResult(chargeId));
    const hook = await renderHook(mutate);
    const variables = { ownerId: 'owner-5', date: '2026-12-31' as const };

    let first: boolean | undefined;
    let second: boolean | undefined;
    await act(async () => {
      first = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.RecoveryReserve,
        ...variables,
      });
      second = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.RecoveryReserve,
        ...variables,
      });
    });

    // true: the charge exists, so the caller refreshes and shows it
    expect(first).toBe(true);
    expect(toastMock.error).not.toHaveBeenCalled();
    const [title, options] = toastMock.info.mock.calls[0] as [
      string,
      { description: string; action: { label: string; onClick: () => void } },
    ];
    expect(title).toBe('Charge already exists');
    expect(options.description).toContain('already exists');
    expect(options.action.label).toBe('Open charge');
    const openMock = vi.spyOn(window, 'open').mockImplementation(() => null);
    options.action.onClick();
    expect(openMock).toHaveBeenCalledWith(`/charges/${chargeId}`, '_blank', 'noopener');
    // nothing was created, so the dedupe guard does not block asking again
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(second).toBe(true);
  });
});

describe('useGenerateFinancialCharge charge whose inputs are missing', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('says what is missing, for every type, and lets it be retried at once', async () => {
    const message =
      'Vacation reserves charge for 2024 was not generated, because data it is computed from is missing\nEmployee e1: gone';
    const mutate = vi.fn().mockResolvedValue({
      error: { graphQLErrors: [{ message, extensions: { code: 'YEAR_END_INPUTS_MISSING' } }] },
    });
    const hook = await renderHook(mutate);

    for (const type of Object.values(FinancialChargeEnum)) {
      const variables = { type, ownerId: 'owner-inputs', date: '2024-12-31' as const };
      let created: boolean | undefined;
      await act(async () => {
        await hook().generateFinancialCharge(variables);
        created = await hook().generateFinancialCharge(variables);
      });
      expect(created).toBe(false);
      expect(toastMock.error).toHaveBeenLastCalledWith(
        'Data is missing',
        expect.objectContaining({ id: `generateFinancialCharge-${type}`, description: message }),
      );
    }
    // twice for each type: the guard did not block the second
    expect(mutate).toHaveBeenCalledTimes(Object.values(FinancialChargeEnum).length * 2);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });
});

describe('getFinancialChargeAlreadyExists', () => {
  it('ignores other errors, and one without the existing charge', () => {
    expect(getFinancialChargeAlreadyExists({ error: undefined })).toBeNull();
    expect(
      getFinancialChargeAlreadyExists({
        error: { graphQLErrors: [{ message: 'locked', extensions: {} }] } as never,
      }),
    ).toBeNull();
    expect(
      getFinancialChargeAlreadyExists({
        error: {
          graphQLErrors: [
            { message: 'x', extensions: { code: 'FINANCIAL_CHARGE_ALREADY_EXISTS' } },
          ],
        } as never,
      }),
    ).toBeNull();
  });
});

describe('useGenerateFinancialCharge charge whose ledger was not generated', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('warns that the new charge has no ledger, with the reason, and still reports the charge', async () => {
    const mutate = vi.fn().mockResolvedValue({
      data: {
        generateVacationReserveCharge: {
          id: 'charge-failed',
          yearEndSlot: {
            id: 'slot',
            status: 'FAILED',
            generatedWithErrors: false,
            failureReasons: ['Vacation reserves expenses tax category is not set'],
          },
        },
      },
    });
    const hook = await renderHook(mutate);

    let exists: boolean | undefined;
    await act(async () => {
      exists = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.VacationReserve,
        ownerId: 'owner-failed-ledger',
        date: '2026-12-31',
      });
    });

    // the charge exists, so the caller refreshes and shows it as failed
    expect(exists).toBe(true);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(
      'Charge created, but its ledger was not generated',
      expect.objectContaining({ id: 'generateFinancialCharge-VacationReserve' }),
    );
    const description = toastMock.warning.mock.calls[0]?.[1].description;
    expect(JSON.stringify(description.props)).toContain(
      'Vacation reserves expenses tax category is not set',
    );
  });

  it.each([
    [
      'was generated with errors',
      { status: 'FAILED', generatedWithErrors: true, failureReasons: ['Deposit "Harbor Savings": an unexpected error'] },
      'Charge created, but its ledger was generated with errors',
    ],
    [
      'was not stored',
      { status: 'STALE', generatedWithErrors: false, failureReasons: [] },
      'Charge created, but its ledger was not stored',
    ],
  ])('warns, without calling it a success, when the ledger %s', async (_, slot, title) => {
    const mutate = vi.fn().mockResolvedValue({
      data: { generateVacationReserveCharge: { id: 'charge-partial', yearEndSlot: { id: 'slot', ...slot } } },
    });
    const hook = await renderHook(mutate);

    let exists: boolean | undefined;
    await act(async () => {
      exists = await hook().generateFinancialCharge({
        type: FinancialChargeEnum.VacationReserve,
        ownerId: `owner-${slot.status}`,
        date: '2026-12-31',
      });
    });

    expect(exists).toBe(true);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(title, expect.anything());
  });

  it('reports success when the ledger was generated', async () => {
    const mutate = vi.fn().mockResolvedValue({
      data: {
        generateVacationReserveCharge: {
          id: 'charge-done',
          yearEndSlot: { id: 'slot', status: 'DONE', failureReasons: [] },
        },
      },
    });
    const hook = await renderHook(mutate);

    await act(async () => {
      await hook().generateFinancialCharge({
        type: FinancialChargeEnum.VacationReserve,
        ownerId: 'owner-done-ledger',
        date: '2026-12-31',
      });
    });

    expect(toastMock.success).toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled();
  });
});
