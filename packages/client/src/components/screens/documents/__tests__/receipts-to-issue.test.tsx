import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReceiptsToIssueDocument } from '../../../../gql/graphql.js';
import { notifyDocumentIssued } from '../../../../hooks/use-on-document-issued.js';
import { ReceiptsToIssuePage } from '../receipts-to-issue.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type QueryOptions = { query: unknown };
type PreviewProps = { chargeId?: string; onIssued?: () => void };

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: QueryOptions) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

// The real preview reads a draft from the server and renders the document form.
vi.mock('../../../common/modals/preview-document-modal.js', () => ({
  PreviewDocumentModal: ({ chargeId, onIssued }: PreviewProps) => (
    <div data-slot="preview" data-charge-id={chargeId}>
      <button type="button" data-slot="issue" onClick={() => onIssued?.()} />
    </div>
  ),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  refetchMock.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function charge(id: string, ownerId: string, debitDate: string, feeDate?: string) {
  return {
    node: {
      id,
      ownerId,
      owner: { id: ownerId, name: `Business ${ownerId}` },
      counterparty: { id: `client-${id}`, name: `Client ${id}` },
      userDescription: null,
      totalAmount: { formatted: '$1,000.00' },
      transactions: [
        ...(feeDate
          ? [{ id: `${id}-fee`, effectiveDate: feeDate, isFee: true, sourceDescription: 'Fee' }]
          : []),
        { id: `${id}-tx`, effectiveDate: debitDate, isFee: false, sourceDescription: `Wire ${id}` },
      ],
    },
  };
}

const answer = (edges: ReturnType<typeof charge>[]): void => {
  useQueryMock.mockReturnValue([
    { data: { charges: { totalCount: edges.length, edges } }, fetching: false },
    refetchMock,
  ]);
};

const render = (url = '/documents/receipts-to-issue'): void =>
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <ReceiptsToIssuePage />
      </MemoryRouter>,
    ),
  );

const rows = () => [...container.querySelectorAll('tbody tr')];
const preview = () => container.querySelector<HTMLElement>('[data-slot="preview"]');

describe('ReceiptsToIssuePage', () => {
  it('lists the payments in the order the server sorted them, with the date the money arrived', () => {
    answer([charge('c1', 'a', '2026-03-08'), charge('c2', 'a', '2026-03-10', '2026-03-06')]);
    render();

    expect(useQueryMock.mock.calls[0]![0].query).toBe(ReceiptsToIssueDocument);
    expect(rows().map(row => row.querySelector('td')!.textContent)).toEqual([
      '08/03/2026',
      '10/03/2026',
    ]);
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('Wire c1'),
      expect.stringContaining('Wire c2'),
    ]);
  });

  it('lists a charge paid in parts by the payment still waiting, with what is left of it', () => {
    const paidInParts = charge('part', 'a', '2026-03-05');
    paidInParts.node.transactions.push({
      id: 'part-tx2',
      effectiveDate: '2026-03-12',
      isFee: false,
      sourceDescription: 'Wire part 2',
    });
    const node = Object.assign(paidInParts.node, {
      metadata: {
        paymentsAwaitingReceipt: [
          { id: 'part-tx2', effectiveDate: '2026-03-12', amount: { formatted: '$400.00' } },
        ],
      },
    });
    // The server sorts by the charge's first payment, which already has its receipt
    answer([{ node }, charge('c1', 'a', '2026-03-08')]);
    render();

    expect(rows().map(row => row.querySelector('td')!.textContent)).toEqual([
      '08/03/2026',
      '12/03/2026',
    ]);
    expect(rows()[1]!.textContent).toContain('$400.00');
    expect(rows()[1]!.textContent).toContain('left of $1,000.00');
    expect(rows().map(row => row.hasAttribute('data-next'))).toEqual([true, false]);
  });

  it('marks the first payment of each business as the next one', () => {
    answer([
      charge('a1', 'a', '2026-03-08'),
      charge('b1', 'b', '2026-03-09'),
      charge('a2', 'a', '2026-03-10'),
    ]);
    render();

    expect(rows().map(row => row.hasAttribute('data-next'))).toEqual([true, true, false]);
    // With more than one business, each row says whose it is.
    expect(rows()[1]!.textContent).toContain('Business b');
  });

  it('opens the preview of a payment from its button, and closes it once issued', () => {
    answer([charge('c1', 'a', '2026-03-08'), charge('c2', 'a', '2026-03-10')]);
    render();
    expect(preview()).toBeNull();

    act(() => rows()[1]!.querySelector('button')!.click());
    expect(preview()!.dataset.chargeId).toBe('c2');

    act(() => container.querySelector<HTMLButtonElement>('[data-slot="issue"]')!.click());
    expect(preview()).toBeNull();
  });

  it('opens the oldest payment’s preview on arrival from the header', () => {
    answer([charge('c1', 'a', '2026-03-08'), charge('c2', 'a', '2026-03-10')]);
    render('/documents/receipts-to-issue?open=next');

    expect(preview()!.dataset.chargeId).toBe('c1');
  });

  it('says so when nothing waits for a receipt', () => {
    answer([]);
    render('/documents/receipts-to-issue?open=next');

    expect(container.textContent).toContain('Nothing to issue');
    expect(preview()).toBeNull();
  });

  it('reads the list again whenever a document was issued', () => {
    answer([charge('c1', 'a', '2026-03-08')]);
    render();

    act(() => notifyDocumentIssued());
    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
  });
});
