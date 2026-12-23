import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChargeExpansionFieldsFragment } from '../../../gql/graphql.js';
import { ChargeExtendedInfoView } from '../charge-extended-info.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Where the charge page offers to issue a document: in the Transactions header while income still
 * waits for a receipt (none at all yet, or a payment no receipt covers), and in the Documents header
 * while one of its documents is open.
 */

vi.mock('../../common/index.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  PreviewDocumentModal: ({ chargeId }: { chargeId: string }): ReactElement => (
    <span data-issue-document={chargeId} />
  ),
}));
vi.mock('../../documents-table/index.js', () => ({ DocumentsTable: () => null }));
vi.mock('../../transactions-table/index.js', () => ({ TransactionsTable: () => null }));
vi.mock('../discussions/charge-discussions-section.js', () => ({
  ChargeDiscussionsSection: () => null,
}));
vi.mock('../bank-value-date-restatements/index.js', () => ({
  BankValueDateRestatementsNotice: () => null,
}));
vi.mock('../extended-info/charge-matches.js', () => ({ ChargeMatches: () => null }));

type Metadata = {
  receiptsCount?: number;
  invoicesCount?: number;
  documentsCount?: number;
  openDocuments?: boolean;
  paymentsAwaitingReceipt?: { id: string }[];
};

const charge = (amount: number, metadata: Metadata = {}) =>
  ({
    __typename: 'CommonCharge',
    id: 'charge-1',
    ownerId: 'business-1',
    metadata: {
      transactionsCount: 2,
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
      ...metadata,
    },
    totalAmount: { raw: amount },
    discussionSummary: { total: 0, open: 0 },
  }) as unknown as ChargeExpansionFieldsFragment;

describe('ChargeExtendedInfoView: issuing a document', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  /** The headers that offer to issue a document. */
  const offeredIn = (fragment: ChargeExpansionFieldsFragment): string[] => {
    act(() =>
      root.render(
        <ChargeExtendedInfoView
          charge={fragment}
          fetching={false}
          failed={false}
          onChange={vi.fn()}
          onChargeDeleted={vi.fn()}
        />,
      ),
    );
    return [...container.querySelectorAll('[data-issue-document="charge-1"]')].map(
      marker => marker.closest('button')?.textContent?.trim() ?? '',
    );
  };

  it('offers it on the transactions of income with no receipt yet', () => {
    expect(offeredIn(charge(2800))).toEqual(['Transactions']);
  });

  it('keeps offering it while a payment of the income waits for its receipt', () => {
    expect(
      offeredIn(
        charge(2800, {
          receiptsCount: 1,
          invoicesCount: 1,
          documentsCount: 2,
          paymentsAwaitingReceipt: [{ id: 'second-transfer' }],
        }),
      ),
    ).toEqual(['Transactions']);
  });

  it('stops offering it once every payment has its receipt', () => {
    expect(
      offeredIn(charge(2800, { receiptsCount: 2, invoicesCount: 1, documentsCount: 3 })),
    ).toEqual([]);
  });

  it('does not offer it on the transactions of an expense', () => {
    expect(offeredIn(charge(-500))).toEqual([]);
  });

  it('offers it on the documents while one of them is open', () => {
    expect(
      offeredIn(charge(-500, { invoicesCount: 1, documentsCount: 1, openDocuments: true })),
    ).toEqual(['Documents']);
    expect(
      offeredIn(charge(2800, { invoicesCount: 1, documentsCount: 1, openDocuments: true })),
    ).toEqual(['Transactions', 'Documents']);
  });
});
