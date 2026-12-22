import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeFilterType, HeaderReceiptsToIssueCountDocument } from '../../../gql/graphql.js';
import { notifyDocumentIssued } from '../../../hooks/use-on-document-issued.js';
import { ROUTES } from '../../../router/routes.js';
import { ReceiptsToIssueBadge, ReceiptsToIssueBadgeView } from '../receipts-to-issue-badge.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type QueryOptions = {
  query: unknown;
  context?: unknown;
  variables?: { filters?: { chargesType?: unknown; withPaymentsAwaitingReceipt?: unknown } };
};

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: QueryOptions) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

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

const render = (element: React.ReactElement): void =>
  act(() => root.render(<MemoryRouter>{element}</MemoryRouter>));

const answer = (data: unknown): void => {
  useQueryMock.mockReturnValue([{ data, fetching: false }, refetchMock]);
};

const badge = (): HTMLAnchorElement | null =>
  container.querySelector<HTMLAnchorElement>('[data-slot="receipts-to-issue-badge"]');

describe('ReceiptsToIssueBadgeView', () => {
  it('shows how many payments wait for a receipt, opening the oldest one', () => {
    render(<ReceiptsToIssueBadgeView count={3} />);

    expect(badge()!.textContent).toBe('3to issue');
    expect(badge()!.getAttribute('href')).toBe('/documents/receipts-to-issue?open=next');
    expect(badge()!.getAttribute('aria-label')).toBe('3 payments waiting for a receipt');
  });

  it('says "payment" for one', () => {
    render(<ReceiptsToIssueBadgeView count={1} />);

    expect(badge()!.getAttribute('aria-label')).toBe('1 payment waiting for a receipt');
  });

  it('is hidden at zero', () => {
    render(<ReceiptsToIssueBadgeView count={0} />);

    expect(badge()).toBeNull();
    expect(container.textContent).toBe('');
  });
});

describe('ReceiptsToIssueBadge', () => {
  it('counts the income with no receipt, without an error toast when it cannot', () => {
    answer({ charges: { totalCount: 4 } });
    render(<ReceiptsToIssueBadge />);

    const options = useQueryMock.mock.calls[0]![0];
    expect(options.query).toBe(HeaderReceiptsToIssueCountDocument);
    expect(options.context).toEqual({ suppressErrorToast: true });
    expect(options.variables?.filters?.chargesType).toBe(ChargeFilterType.Income);
    expect(options.variables?.filters?.withPaymentsAwaitingReceipt).toBe(true);
    expect(badge()!.textContent).toContain('4');
  });

  it('shows nothing until the count arrives', () => {
    answer(undefined);
    render(<ReceiptsToIssueBadge />);

    expect(badge()).toBeNull();
  });

  it('reads the count again whenever a document was issued, and not after it unmounted', () => {
    answer({ charges: { totalCount: 2 } });
    render(<ReceiptsToIssueBadge />);
    expect(refetchMock).not.toHaveBeenCalled();

    act(() => notifyDocumentIssued());
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });

    act(() => root.render(<div />));
    act(() => notifyDocumentIssued());
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('the Receipts to Issue page', () => {
  it('has an address, which can ask to open the oldest preview', () => {
    expect(ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE()).toBe('/documents/receipts-to-issue');
    expect(ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE(true)).toBe(
      '/documents/receipts-to-issue?open=next',
    );
  });
});
