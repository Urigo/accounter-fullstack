import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
}));

vi.mock('urql', () => ({
  useQuery: useQueryMock,
}));

vi.mock('../../approval-control.js', () => ({
  ApprovalControl: () => null,
  gqlStatusToStepStatus: (status: string) => status.toLowerCase(),
}));

vi.mock('../../step-base.js', () => ({
  BaseStepCard: ({
    actions,
  }: {
    actions?: Array<{ label: string; href?: string; openInNewTab?: boolean }>;
  }) =>
    React.createElement(
      'div',
      null,
      ...(actions ?? []).map(action =>
        React.createElement(
          'a',
          {
            key: action.label,
            href: action.href,
            target: action.openInNewTab ? '_blank' : undefined,
            'data-testid': `action-${action.label}`,
          },
          action.label,
        ),
      ),
    ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import { Step02LedgerChanges } from '../index.js';

const OWNER = 'owner-1';

async function render(manualStatus?: string) {
  useQueryMock.mockReturnValue([
    { data: undefined, fetching: false, error: undefined },
    vi.fn(),
  ]);

  const container = document.createElement('div');
  document.body.append(container);
  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(Step02LedgerChanges, {
        id: '2',
        title: 'Check Pending Ledger Changes',
        year: 2025,
        adminBusinessId: OWNER,
        manualData: manualStatus
          ? ([{ id: `${OWNER}:2`, stepId: '2', status: manualStatus, notes: null }] as never)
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

describe('Step02LedgerChanges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens View Ledger Status in a new tab in both the initial and persisted states', async () => {
    for (const manualStatus of [undefined, 'PENDING']) {
      const { container, cleanup } = await render(manualStatus);
      const link = container.querySelector('[data-testid="action-View Ledger Status"]');

      expect(link).not.toBeNull();
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('href')).toContain('byOwners');

      await cleanup();
    }
  });
});
