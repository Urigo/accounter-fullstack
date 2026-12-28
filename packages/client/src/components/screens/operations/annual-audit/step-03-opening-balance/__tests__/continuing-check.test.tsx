import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useQueryMock, setExplanationMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  setExplanationMock: vi.fn(),
}));

vi.mock('../../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../../relay/testing.js')).mockedSectionQuery(
    useQueryMock,
  ),
}));

vi.mock('react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
    React.createElement('a', { href: to }, children),
}));

vi.mock('@/router/routes.js', () => ({
  ROUTES: { REPORTS: { TRIAL_BALANCE: () => '/trial-balance' } },
  getFinancialEntityHref: (entity: { id: string }) => `/businesses/${entity.id}`,
}));

vi.mock('@/hooks/use-set-annual-audit-opening-balance-explanation.js', () => ({
  useSetAnnualAuditOpeningBalanceExplanation: () => ({
    fetching: false,
    setExplanation: setExplanationMock,
  }),
}));

vi.mock('../../approval-control.js', () => ({
  ApprovalControl: ({ completionBlockedReason }: { completionBlockedReason?: string | null }) =>
    React.createElement('div', {
      'data-testid': 'approval-control',
      'data-blocked-reason': completionBlockedReason ?? '',
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import {
  completionBlockedReason,
  ContinuingOpeningBalanceCheck,
  signedOffSourceText,
} from '../continuing-check.js';

type Check = Parameters<typeof signedOffSourceText>[0];

function makeCheck(overrides: Partial<Check> = {}): Check {
  return {
    id: 'owner-1:2025',
    closingDate: '2024-12-31',
    source: 'FINAL_BALANCE_SHEET',
    templateName: 'Balance Sheet 2024',
    capturedAt: '2025-04-01T10:00:00.000Z',
    comparedCount: 12,
    unexplainedCount: 0,
    differences: [],
    ...overrides,
  } as Check;
}

function makeDifference(
  overrides: Partial<Check['differences'][number]> = {},
): Check['differences'][number] {
  return {
    id: 'owner-1:2025:supplier-1',
    entityId: 'supplier-1',
    entity: { id: 'supplier-1', name: 'Supplier One', __typename: 'LtdFinancialEntity' },
    signedOff: { formatted: '₪1,000.00' },
    books: { formatted: '₪1,250.00' },
    difference: { formatted: '₪250.00' },
    explanation: null,
    explainedDifference: null,
    isExplained: false,
    ...overrides,
  } as Check['differences'][number];
}

async function render(state: { data?: unknown; fetching?: boolean; error?: unknown }): Promise<{
  container: HTMLDivElement;
  refetch: ReturnType<typeof vi.fn>;
  cleanup: () => Promise<void>;
}> {
  const refetch = vi.fn();
  useQueryMock.mockReturnValue([
    { data: state.data, fetching: !!state.fetching, error: state.error },
    refetch,
  ]);
  const container = document.createElement('div');
  document.body.append(container);
  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(ContinuingOpeningBalanceCheck, {
        ownerId: 'owner-1',
        year: 2025,
        stepId: '3',
        onSaved: vi.fn(),
      }),
    );
    await Promise.resolve();
  });
  return {
    container,
    refetch,
    cleanup: async () => {
      await act(async () => {
        root?.unmount();
        await Promise.resolve();
      });
      container.remove();
    },
  };
}

describe('signedOffSourceText', () => {
  it('names the final Balance Sheet baseline', () => {
    const text = signedOffSourceText(makeCheck());
    expect(text).toContain('Balance Sheet 2024');
    expect(text).toContain('31/12/2024');
  });

  it('names the year-end lock', () => {
    const text = signedOffSourceText(makeCheck({ source: 'YEAR_END_LOCK' as Check['source'] }));
    expect(text).toContain('locked through 31/12/2024');
  });

  it('says nothing without signed-off figures', () => {
    expect(signedOffSourceText(makeCheck({ source: 'NONE' as Check['source'] }))).toBe('');
  });
});

describe('completionBlockedReason', () => {
  it('allows completion when every difference is explained', () => {
    expect(completionBlockedReason(makeCheck())).toBeNull();
    expect(completionBlockedReason(undefined)).toBeNull();
  });

  it('counts the unexplained differences', () => {
    expect(completionBlockedReason(makeCheck({ unexplainedCount: 1 }))).toContain('1 difference');
    expect(completionBlockedReason(makeCheck({ unexplainedCount: 3 }))).toContain(
      '3 differences',
    );
  });
});

describe('ContinuingOpeningBalanceCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reports agreement and leaves completion open', async () => {
    const { container, cleanup } = await render({
      data: { annualAuditOpeningBalanceCheck: makeCheck() },
    });
    expect(container.textContent).toContain('The books agree with the signed-off balances');
    expect(container.querySelectorAll('[data-testid="opening-balance-difference"]')).toHaveLength(
      0,
    );
    const approval = container.querySelector('[data-testid="approval-control"]');
    expect(approval?.getAttribute('data-blocked-reason')).toBe('');
    await cleanup();
  });

  it('lists each difference and blocks completion until it is explained', async () => {
    const { container, cleanup } = await render({
      data: {
        annualAuditOpeningBalanceCheck: makeCheck({
          unexplainedCount: 1,
          differences: [
            makeDifference(),
            makeDifference({
              id: 'owner-1:2025:supplier-2',
              entityId: 'supplier-2',
              entity: null,
              explanation: 'Audit adjustment posted after the lock',
              isExplained: true,
            }),
          ],
        }),
      },
    });
    expect(container.textContent).toContain(
      '2 of 12 accounts differ from the signed-off balances',
    );
    const rows = container.querySelectorAll('[data-testid="opening-balance-difference"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Supplier One');
    expect(rows[0].textContent).toContain('Needs an explanation');
    expect(rows[0].textContent).toContain('₪250.00');
    expect(rows[1].textContent).toContain('supplier-2');
    expect(rows[1].textContent).toContain('Explained');
    const approval = container.querySelector('[data-testid="approval-control"]');
    expect(approval?.getAttribute('data-blocked-reason')).toContain('1 difference');
    await cleanup();
  });

  it('flags an explanation written for another difference', async () => {
    const { container, cleanup } = await render({
      data: {
        annualAuditOpeningBalanceCheck: makeCheck({
          unexplainedCount: 1,
          differences: [
            makeDifference({
              explanation: 'Old reason',
              explainedDifference: { formatted: '₪100.00' },
            }),
          ],
        }),
      },
    });
    expect(container.textContent).toContain('Explained for a difference of ₪100.00');
    await cleanup();
  });

  it('saves an explanation and reloads the check', async () => {
    setExplanationMock.mockResolvedValue({ id: 'owner-1:2025', unexplainedCount: 0 });
    const { container, refetch, cleanup } = await render({
      data: {
        annualAuditOpeningBalanceCheck: makeCheck({
          unexplainedCount: 1,
          differences: [makeDifference()],
        }),
      },
    });
    const textarea = container.querySelector('textarea')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(textarea, '  Prepaid expense reclassified  ');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const button = [...container.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Save explanation'),
    )!;
    expect(button.disabled).toBe(false);
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect(setExplanationMock).toHaveBeenCalledWith({
      input: {
        ownerId: 'owner-1',
        year: 2025,
        entityId: 'supplier-1',
        explanation: 'Prepaid expense reclassified',
      },
    });
    expect(refetch).toHaveBeenCalled();
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'ContinuingCheckQuery',
        variables: { ownerId: 'owner-1', year: 2025 },
      }),
    );
    await cleanup();
  });

  it('falls back to the trial balance when nothing was signed off', async () => {
    const { container, cleanup } = await render({
      data: {
        annualAuditOpeningBalanceCheck: makeCheck({ source: 'NONE' as Check['source'] }),
      },
    });
    expect(container.textContent).toContain('No signed-off balances to compare with');
    expect(container.querySelector('a[href="/trial-balance"]')).not.toBeNull();
    await cleanup();
  });

  it('shows the error when the check fails', async () => {
    const { container, cleanup } = await render({ error: new Error('boom') });
    expect(container.textContent).toContain('The opening balances could not be checked');
    expect(container.textContent).toContain('boom');
    await cleanup();
  });
});
