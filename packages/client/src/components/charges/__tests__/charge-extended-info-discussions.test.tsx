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
  itemKey?: string | null;
  onClearItem?: () => void;
  onChange: () => void;
};

type ItemDiscussionsProps = {
  summaries: ReadonlyMap<string, { total: number; open: number }>;
  onOpen: (itemId: string) => void;
};

const { sectionMock, documentsTableMock, transactionsTableMock } = vi.hoisted(() => ({
  sectionMock: vi.fn<(props: SectionProps) => void>(),
  documentsTableMock: vi.fn<(props: { discussions?: ItemDiscussionsProps }) => void>(),
  transactionsTableMock: vi.fn<(props: { discussions?: ItemDiscussionsProps }) => void>(),
}));

// The tables are the ones under test only as far as what they are given.
vi.mock('../../documents-table/index.js', () => ({
  DocumentsTable: (props: { discussions?: ItemDiscussionsProps }): ReactElement => {
    documentsTableMock(props);
    return <div data-testid="documents-table" />;
  },
}));
vi.mock('../../transactions-table/index.js', () => ({
  TransactionsTable: (props: { discussions?: ItemDiscussionsProps }): ReactElement => {
    transactionsTableMock(props);
    return <div data-testid="transactions-table" />;
  },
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
      paymentsAwaitingReceipt: [],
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
    documentsTableMock.mockReset();
    transactionsTableMock.mockReset();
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

  it('is not there for a charge with no discussions: the first one starts from the actions menu', () => {
    render({ total: 0, open: 0 });
    expect(
      [...container.querySelectorAll('button')].some(button =>
        button.textContent?.startsWith('Discussions'),
      ),
    ).toBe(false);
    expect(container.querySelector('[data-discussions-open-count]')).toBeNull();
    expect(sectionMock).not.toHaveBeenCalled();
  });

  it('appears, open, once the charge has its first discussion', () => {
    render({ total: 0, open: 0 });
    render({ total: 1, open: 1 });
    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(sectionMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chargeId: 'charge-1',
        businessId: 'business-1',
        summary: { total: 1, open: 1 },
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

  /** A charge with one document and one transaction, each carrying its own counter. */
  const withItems = {
    metadata: {
      transactionsCount: 1,
      documentsCount: 1,
      receiptsCount: 0,
      invoicesCount: 1,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
      depreciationDisposalsCount: 0,
      isLedgerLocked: false,
      openDocuments: false,
      paymentsAwaitingReceipt: [],
    },
    additionalDocuments: [
      {
        id: 'doc-1',
        documentType: 'INVOICE',
        serialNumber: '1042',
        date: '2026-03-01',
        discussionSummary: { total: 2, open: 1 },
      },
      { id: 'doc-2', documentType: 'RECEIPT', discussionSummary: { total: 0, open: 0 } },
    ],
    transactions: [
      {
        id: 'tx-1',
        eventDate: '2026-03-03',
        amount: { raw: -1000, formatted: '-1,000.00 ₪' },
        sourceDescription: 'Bank transfer',
        discussionSummary: { total: 1, open: 0 },
      },
    ],
  };

  it('gives the documents and transactions tables their counts, and a way to open the section', () => {
    render({ total: 3, open: 1 }, withItems);

    const documents = documentsTableMock.mock.lastCall?.[0].discussions;
    expect(documents?.summaries.get('doc-1')).toEqual({ total: 2, open: 1 });
    expect(documents?.summaries.get('doc-2')).toEqual({ total: 0, open: 0 });
    const transactions = transactionsTableMock.mock.lastCall?.[0].discussions;
    expect(transactions?.summaries.get('tx-1')).toEqual({ total: 1, open: 0 });
  });

  it('opens the section on a document when the counter on its row is pressed', () => {
    render({ total: 3, open: 1 }, withItems);
    expect(sectionMock.mock.lastCall?.[0].itemKey).toBeNull();

    act(() => documentsTableMock.mock.lastCall?.[0].discussions?.onOpen('doc-1'));

    expect(sectionMock.mock.lastCall?.[0].itemKey).toBe('document:doc-1');
  });

  it('opens the section on a transaction, and shows every discussion again when asked', () => {
    render({ total: 3, open: 1 }, withItems);

    act(() => transactionsTableMock.mock.lastCall?.[0].discussions?.onOpen('tx-1'));
    expect(sectionMock.mock.lastCall?.[0].itemKey).toBe('transaction:tx-1');

    act(() => sectionMock.mock.lastCall?.[0].onClearItem?.());
    expect(sectionMock.mock.lastCall?.[0].itemKey).toBeNull();
  });

  it('opens a closed Discussions section when a counter is pressed', () => {
    render({ total: 1, open: 0 }, { ...withItems, discussionSummary: { total: 1, open: 0 } });
    // It opens by itself with the charge's discussions; close it first.
    const trigger = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button =>
      button.textContent?.startsWith('Discussions'),
    )!;
    act(() => trigger.click());
    expect(trigger.getAttribute('data-state')).toBe('closed');

    act(() => documentsTableMock.mock.lastCall?.[0].discussions?.onOpen('doc-1'));

    expect(trigger.getAttribute('data-state')).toBe('open');
  });

  it('shows the section, on the document, when a charge with none starts one from a document', () => {
    render({ total: 0, open: 0 }, withItems);
    expect(container.querySelector('[data-testid="discussions-section"]')).toBeNull();

    act(() => documentsTableMock.mock.lastCall?.[0].discussions?.onOpen('doc-1'));

    expect(container.querySelector('[data-testid="discussions-section"]')).not.toBeNull();
    expect(sectionMock.mock.lastCall?.[0].itemKey).toBe('document:doc-1');

    // Showing every discussion again leaves nothing to show: the section goes.
    act(() => sectionMock.mock.lastCall?.[0].onClearItem?.());
    expect(container.querySelector('[data-testid="discussions-section"]')).toBeNull();
  });
});
