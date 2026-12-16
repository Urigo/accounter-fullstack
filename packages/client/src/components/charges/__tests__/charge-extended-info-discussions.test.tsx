import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChargeExpansionFieldsFragment } from '../../../gql/graphql.js';
import { ChargeExtendedInfoView } from '../charge-extended-info.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { sectionMock } = vi.hoisted(() => ({
  sectionMock: vi.fn<(props: { chargeId: string; summary: unknown }) => void>(),
}));

vi.mock('../discussions/charge-discussions-section.js', () => ({
  ChargeDiscussionsSection: (props: { chargeId: string; summary: unknown }): ReactElement => {
    sectionMock(props);
    return <div data-testid="discussions-section" />;
  },
}));
vi.mock('../bank-value-date-restatements/index.js', () => ({
  BankValueDateRestatementsNotice: () => null,
}));
vi.mock('../extended-info/charge-matches.js', () => ({ ChargeMatches: () => null }));

const charge = (discussionSummary: { total: number; open: number }) =>
  ({
    __typename: 'CommonCharge',
    id: 'charge-1',
    metadata: {
      transactionsCount: 0,
      documentsCount: 0,
      receiptsCount: 0,
      invoicesCount: 0,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
      depreciationDisposalsCount: 0,
      isLedgerLocked: false,
      openDocuments: false,
    },
    totalAmount: { raw: 0 },
    discussionSummary,
  }) as unknown as ChargeExpansionFieldsFragment;

describe('ChargeExtendedInfoView: the Discussions section', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    sectionMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (summary: { total: number; open: number }): void =>
    act(() =>
      root.render(
        <ChargeExtendedInfoView
          charge={charge(summary)}
          fetching={false}
          failed={false}
          onChange={vi.fn()}
          onChargeDeleted={vi.fn()}
        />,
      ),
    );

  it('is left out for a charge with no discussions', () => {
    render({ total: 0, open: 0 });
    expect(container.textContent).not.toContain('Discussions');
    expect(sectionMock).not.toHaveBeenCalled();
  });

  it('opens with the charge’s discussions, and counts the open issues', () => {
    render({ total: 3, open: 2 });
    expect(container.textContent).toContain('Discussions');
    expect(container.querySelector('[data-discussions-open-count]')?.textContent).toBe('2 open');
    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(sectionMock).toHaveBeenLastCalledWith({
      chargeId: 'charge-1',
      summary: { total: 3, open: 2 },
    });
  });

  it('shows no open count when there are only notes and resolved issues', () => {
    render({ total: 1, open: 0 });
    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(container.querySelector('[data-discussions-open-count]')).toBeNull();
  });
});
