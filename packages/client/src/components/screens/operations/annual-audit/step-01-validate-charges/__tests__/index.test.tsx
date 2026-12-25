import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── hoisted mocks ──────────────────────────────────────────────────────────

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  refetchMock: vi.fn(async () => undefined),
}));

vi.mock('../../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

vi.mock('../../approval-control.js', () => ({
  ApprovalControl: () => null,
}));

// Stub BaseStepCard: render actions as links or buttons, then the footer
vi.mock('../../step-base.js', () => ({
  BaseStepCard: ({
    footer,
    actions,
  }: {
    footer?: React.ReactNode;
    actions?: Array<{
      label: string;
      href?: string;
      openInNewTab?: boolean;
      onClick?: () => void;
    }>;
  }) =>
    React.createElement(
      'div',
      null,
      ...(actions ?? []).map(action =>
        React.createElement(
          action.onClick ? 'button' : 'a',
          {
            key: action.label,
            onClick: action.onClick,
            href: action.href,
            target: action.openInNewTab ? '_blank' : undefined,
            'data-testid': `action-${action.label}`,
          },
          action.label,
        ),
      ),
      React.createElement('div', { 'data-testid': 'footer' }, footer),
    ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import type { StepStatus } from '../../step-base.js';
import { Step01ValidateCharges } from '../index.js';

// ── helpers ────────────────────────────────────────────────────────────────

const OWNER = 'owner-1';

type Counts = {
  totalCharges: number;
  approvedCount: number;
  pendingCount: number;
  unapprovedCount: number;
};

async function render(props: {
  /** Counts returned by the approval-status query; `null` = not fetched */
  counts: Counts | null;
  /** Persisted manual status for this step, if any */
  manualStatus?: string;
  error?: Error;
  onStatusChange?: (id: string, status: StepStatus) => void;
}) {
  const { counts, manualStatus, error, onStatusChange } = props;
  useQueryMock.mockReturnValue([
    {
      data: counts ? { accountantApprovalStatus: counts } : undefined,
      fetching: false,
      error,
    },
    refetchMock,
  ]);

  const container = document.createElement('div');
  document.body.append(container);
  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(Step01ValidateCharges, {
        id: '1',
        title: 'Validate All Charges',
        year: 2025,
        adminBusinessId: OWNER,
        onStatusChange,
        savedSteps: manualStatus
          ? ([{ id: `${OWNER}:1`, stepId: '1', status: manualStatus, notes: null }] as never)
          : [],
      }),
    );
    await Promise.resolve();
  });

  const cleanup = async () => {
    await act(async () => {
      root?.unmount();
      await Promise.resolve();
    });
    container.remove();
  };
  return { container, cleanup };
}

function footerText(container: HTMLElement) {
  return container.querySelector('[data-testid="footer"]')?.textContent ?? '';
}

// ── tests ──────────────────────────────────────────────────────────────────

describe('Step01ValidateCharges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not report charges needing attention before the counts are fetched', async () => {
    const { container, cleanup } = await render({ counts: null, manualStatus: 'PENDING' });

    expect(footerText(container)).not.toContain('need attention');
    expect(footerText(container)).toContain('Not checked');

    await cleanup();
  });

  it('reports zero when every charge is approved', async () => {
    const { container, cleanup } = await render({
      counts: { totalCharges: 5, approvedCount: 5, pendingCount: 0, unapprovedCount: 0 },
    });

    expect(footerText(container)).toContain('0 need attention');

    await cleanup();
  });

  it('sums pending and unapproved charges', async () => {
    const { container, cleanup } = await render({
      counts: { totalCharges: 10, approvedCount: 7, pendingCount: 2, unapprovedCount: 1 },
    });

    expect(footerText(container)).toContain('3 need attention');

    await cleanup();
  });

  it('counts the charges on its own only when no status is saved, else when asked to', async () => {
    const lastPause = () => useQueryMock.mock.lastCall![0].pause;

    const unsaved = await render({ counts: null });
    expect(lastPause()).toBe(false);
    await unsaved.cleanup();

    const saved = await render({ counts: null, manualStatus: 'COMPLETED' });
    expect(lastPause()).toBe(true);
    const revalidate = saved.container.querySelector<HTMLButtonElement>(
      '[data-testid="action-Revalidate"]',
    )!;
    await act(async () => revalidate.click());
    expect(lastPause()).toBe(false);
    expect(refetchMock).toHaveBeenCalledTimes(1);
    await saved.cleanup();
  });

  it('stands by the saved status, else by the counts', async () => {
    const onStatusChange = vi.fn();
    const almostDone = { totalCharges: 10, approvedCount: 8, pendingCount: 2, unapprovedCount: 0 };
    for (const [manualStatus, expected] of [
      [undefined, 'in-progress'],
      ['COMPLETED', 'completed'],
    ] as const) {
      const { cleanup } = await render({ counts: almostDone, manualStatus, onStatusChange });
      expect(onStatusChange).toHaveBeenLastCalledWith('1', expected);
      await cleanup();
    }
  });

  it('does not load forever when the counts cannot be read', async () => {
    const onStatusChange = vi.fn();
    const { cleanup } = await render({ counts: null, error: new Error('refused'), onStatusChange });
    expect(onStatusChange).toHaveBeenLastCalledWith('1', 'pending');
    await cleanup();
  });

  it('opens Review Charges in a new tab', async () => {
    for (const manualStatus of [undefined, 'PENDING']) {
      const { container, cleanup } = await render({ counts: null, manualStatus });

      const link = container.querySelector('[data-testid="action-Review Charges"]');
      expect(link?.getAttribute('target')).toBe('_blank');

      await cleanup();
    }
  });
});
