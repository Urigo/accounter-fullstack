import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChargeExpansionFieldsFragment } from '../../../gql/graphql.js';
import { ChargeExtendedInfoView } from '../charge-extended-info.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type SectionProps = {
  chargeId: string;
  businessId: string;
  summary: unknown;
  items: { key: string; label: string; item: unknown }[];
  onChange: () => void;
};

const { sectionMock } = vi.hoisted(() => ({
  sectionMock: vi.fn<(props: SectionProps) => void>(),
}));

vi.mock('../discussions/charge-discussions-section.js', () => ({
  ChargeDiscussionsSection: (props: SectionProps): ReactElement => {
    sectionMock(props);
    return <div data-testid="discussions-section" />;
  },
}));
vi.mock('../bank-value-date-restatements/index.js', () => ({
  BankValueDateRestatementsNotice: () => null,
}));
vi.mock('../extended-info/charge-matches.js', () => ({ ChargeMatches: () => null }));

const charge = (discussionSummary: { total: number; open: number }, extra: object = {}) =>
  ({
    __typename: 'CommonCharge',
    id: 'charge-1',
    ownerId: 'business-1',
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
    ...extra,
  }) as unknown as ChargeExpansionFieldsFragment;

const onChange = vi.fn<() => void>();

describe('ChargeExtendedInfoView: the Discussions section', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    sectionMock.mockReset();
    onChange.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (summary: { total: number; open: number }, extra: object = {}): void =>
    act(() =>
      root.render(
        <ChargeExtendedInfoView
          charge={charge(summary, extra)}
          fetching={false}
          failed={false}
          onChange={onChange}
          onChargeDeleted={vi.fn()}
        />,
      ),
    );

  const openDiscussions = (): void => {
    const trigger = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button =>
      button.textContent?.startsWith('Discussions'),
    )!;
    act(() => trigger.click());
  };

  it('is there for a charge with no discussions, closed, so that one can be started', () => {
    render({ total: 0, open: 0 });
    expect(container.textContent).toContain('Discussions');
    expect(container.querySelector('[data-discussions-open-count]')).toBeNull();
    expect(sectionMock).not.toHaveBeenCalled();

    openDiscussions();
    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(sectionMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chargeId: 'charge-1',
        businessId: 'business-1',
        summary: { total: 0, open: 0 },
      }),
    );
  });

  it('opens by itself with the charge’s discussions, and counts the open issues', () => {
    render({ total: 3, open: 2 });
    expect(container.textContent).toContain('Discussions');
    expect(container.querySelector('[data-discussions-open-count]')?.textContent).toBe('2 open');
    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(sectionMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ chargeId: 'charge-1', summary: { total: 3, open: 2 } }),
    );
  });

  it('shows no open count when there are only notes and resolved issues', () => {
    render({ total: 1, open: 0 });
    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(container.querySelector('[data-discussions-open-count]')).toBeNull();
  });

  it('offers the charge alone while its documents and transactions have not arrived', () => {
    render({ total: 1, open: 0 });
    expect(sectionMock.mock.lastCall?.[0].items).toEqual([
      { key: 'charge', label: 'The charge', item: { chargeId: 'charge-1' } },
    ]);
  });

  it('offers the charge, then its documents and transactions, once they have arrived', () => {
    render(
      { total: 1, open: 0 },
      {
        additionalDocuments: [
          { id: 'doc-1', documentType: 'INVOICE', serialNumber: '1042', date: '2026-03-01' },
        ],
        transactions: [
          {
            id: 'tx-1',
            eventDate: '2026-03-03',
            amount: { raw: -1000, formatted: '-1,000.00 ₪' },
            sourceDescription: 'Bank transfer',
          },
        ],
      },
    );
    expect(sectionMock.mock.lastCall?.[0].items).toEqual([
      { key: 'charge', label: 'The charge', item: { chargeId: 'charge-1' } },
      {
        key: 'document:doc-1',
        label: 'Tax Invoice 1042 · 2026-03-01',
        item: { documentId: 'doc-1' },
      },
      {
        key: 'transaction:tx-1',
        label: 'Transaction · 2026-03-03 · -1,000.00 ₪ · Bank transfer',
        item: { transactionId: 'tx-1' },
      },
    ]);
  });

  it('hands the section the way to read the charge again', () => {
    render({ total: 1, open: 0 });
    sectionMock.mock.lastCall?.[0].onChange();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
