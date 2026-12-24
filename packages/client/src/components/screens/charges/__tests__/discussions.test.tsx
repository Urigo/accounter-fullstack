import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscussionKind,
  DiscussionsPageDocument,
  DiscussionViewFieldsFragmentDoc,
  type DiscussionViewFieldsFragment,
} from '../../../../gql/graphql.js';
import { makeFragmentData } from '../../../../gql/index.js';
import {
  BUSINESS_ID,
  CHARGE_ID,
  discussion,
  ON_INVOICE,
} from '../../../charges/discussions/__tests__/discussion-fixtures.js';
import { submit, writeText } from '../../../charges/discussions/__tests__/discussion-helpers.js';
import { onDiscussionsChanged } from '../../../charges/discussions/discussion-changes.js';
import { chargeStripParts } from '../../../charges/discussions/discussions-results.js';
import { DiscussionsPage, SEARCH_DEBOUNCE_MS } from '../discussions.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type QueryOptions = { query: unknown; variables?: Record<string, unknown> };
type Variables = { filter: Record<string, unknown>; first: number; after: string | null };

const { useQueryMock, refetchMock, replyMock, resolveMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: QueryOptions) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
  replyMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  resolveMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));
vi.mock('../../../../relay/section-query.js', () => ({
  // The open-issues count, the page's one read through Relay.
  useSectionQuery: () => [
    { data: { discussionCounts: { openIssues } }, fetching: false },
    refetchMock,
  ],
}));
vi.mock('../../../../hooks/use-start-discussion.js', () => ({
  useStartDiscussion: () => ({ fetching: false, startDiscussion: vi.fn() }),
}));
vi.mock('../../../../hooks/use-reply-to-discussion.js', () => ({
  useReplyToDiscussion: () => ({ fetching: false, replyToDiscussion: replyMock }),
}));
vi.mock('../../../../hooks/use-resolve-discussion.js', () => ({
  useResolveDiscussion: () => ({ fetching: false, resolveDiscussion: resolveMock }),
}));
vi.mock('../../../../hooks/use-reopen-discussion.js', () => ({
  useReopenDiscussion: () => ({ fetching: false, reopenDiscussion: vi.fn() }),
}));
vi.mock('../../../../hooks/use-set-discussion-kind.js', () => ({
  useSetDiscussionKind: () => ({ fetching: false, setDiscussionKind: vi.fn() }),
}));
vi.mock('../../../../hooks/use-edit-discussion-message.js', () => ({
  useEditDiscussionMessage: () => ({ fetching: false, editDiscussionMessage: vi.fn() }),
}));
vi.mock('../../../../hooks/use-remove-discussion-message.js', () => ({
  useRemoveDiscussionMessage: () => ({ fetching: false, removeDiscussionMessage: vi.fn() }),
}));

/** What a window of the results holds: the discussions, where it ends and whether more follow. */
type Window = {
  discussions: DiscussionViewFieldsFragment[];
  /** Business and charge of each, by discussion id; a discussion not named has the test charge. */
  noCharge?: string[];
  endCursor?: string | null;
  hasNextPage?: boolean;
  totalCount?: number;
};

const edgeOf = (item: DiscussionViewFieldsFragment, noCharge: string[]) => ({
  cursor: `cursor-${item.id}`,
  node: {
    // The fragment's data is the discussion itself: what the page adds on top comes after it.
    ...makeFragmentData(item, DiscussionViewFieldsFragmentDoc),
    id: item.id,
    isOpen: item.isOpen,
    charge: noCharge.includes(item.id)
      ? null
      : {
          id: CHARGE_ID,
          ownerId: BUSINESS_ID,
          userDescription: 'Hosting, March',
          minEventDate: '2026-03-12',
          totalAmount: { formatted: '₪1,200.00' },
          counterparty: { id: 'counterparty-1', name: 'Acme Ltd' },
        },
    onDocument: item.onDocument && { ...item.onDocument, ownerId: BUSINESS_ID },
    onTransaction: null,
  },
});

let openIssues = 2;
/** The windows the server holds, by the cursor they follow ('' for the first). */
let windows: Record<string, Window> = {};

const pageCalls = (): Variables[] =>
  useQueryMock.mock.calls
    .map(([options]) => options)
    .filter(options => options.query === DiscussionsPageDocument)
    .map(options => options.variables as unknown as Variables);

const lastFirstWindowFilter = (): Record<string, unknown> =>
  pageCalls()
    .filter(variables => variables.after === null)
    .at(-1)!.filter;

let container: HTMLDivElement;
let root: Root;
const changedElsewhere = vi.fn<() => void>();
let stopListening: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  openIssues = 2;
  windows = { '': { discussions: [discussion('first'), discussion('second')] } };
  for (const mock of [useQueryMock, refetchMock, replyMock, resolveMock, changedElsewhere]) {
    mock.mockReset();
  }
  useQueryMock.mockImplementation(({ query, variables }) => {
    if (query === DiscussionsPageDocument) {
      const { after } = variables as unknown as Variables;
      const page = windows[after ?? ''];
      if (!page) {
        return [{ data: undefined, fetching: true }, refetchMock];
      }
      const edges = page.discussions.map(item => edgeOf(item, page.noCharge ?? []));
      return [
        {
          data: {
            discussions: {
              totalCount: page.totalCount ?? page.discussions.length,
              pageInfo: {
                hasNextPage: page.hasNextPage ?? false,
                endCursor: page.endCursor ?? edges.at(-1)?.cursor ?? null,
              },
              edges,
            },
          },
          fetching: false,
        },
        refetchMock,
      ];
    }
    // The mention picker's members, and anything else: nothing.
    return [{ data: undefined, fetching: false }, refetchMock];
  });
  stopListening = onDiscussionsChanged(changedElsewhere);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  stopListening();
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const renderPage = (url = '/charges/discussions'): void =>
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <DiscussionsPage />
      </MemoryRouter>,
    ),
  );

const shownIds = (): string[] =>
  [...container.querySelectorAll<HTMLElement>('[data-discussion-id]')].map(
    element => element.dataset['discussionId']!,
  );

const tabs = (): HTMLButtonElement[] => [
  ...container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
];

const searchBox = (): HTMLInputElement =>
  container.querySelector<HTMLInputElement>('input[aria-label="Search discussions"]')!;

const typeSearch = (value: string): void =>
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(searchBox(), value);
    searchBox().dispatchEvent(new Event('input', { bubbles: true }));
  });

/** Radix tabs switch on mouse down, not on click. */
const openTab = (tab: HTMLElement): void =>
  act(() => {
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    tab.focus();
  });

describe('DiscussionsPage: tabs', () => {
  it('opens on the open issues, asking the server for open issues only', () => {
    renderPage();

    expect(lastFirstWindowFilter()).toEqual({ openOnly: true });
    expect(pageCalls()[0]).toMatchObject({ first: 20, after: null });
    expect(tabs().map(tab => tab.textContent)).toEqual(['Open issues (2)', 'All']);
    expect(tabs()[0]!.getAttribute('data-state')).toBe('active');
    expect(shownIds()).toEqual(['first', 'second']);
  });

  it('lists every discussion under All, with no filter', () => {
    renderPage();
    openTab(tabs()[1]!);

    expect(tabs()[1]!.getAttribute('data-state')).toBe('active');
    expect(lastFirstWindowFilter()).toEqual({});
  });

  it('opens on All from the address', () => {
    renderPage('/charges/discussions?tab=all');

    expect(tabs()[1]!.getAttribute('data-state')).toBe('active');
    expect(lastFirstWindowFilter()).toEqual({});
  });

  it('starts again from the first window when the tab changes', () => {
    windows = {
      '': { discussions: [discussion('first')], hasNextPage: true, endCursor: 'c1' },
      c1: { discussions: [discussion('second')] },
    };
    renderPage();
    act(() => container.querySelector<HTMLButtonElement>('[data-load-more]')!.click());
    expect(shownIds()).toEqual(['first', 'second']);

    openTab(tabs()[1]!);
    expect(shownIds()).toEqual(['first']);
  });
});

describe('DiscussionsPage: the open count', () => {
  it('shows the number of open issues', () => {
    openIssues = 7;
    renderPage();

    expect(tabs()[0]!.textContent).toBe('Open issues (7)');
  });

  it('shows it at zero, on every tab, where the header hides it', () => {
    openIssues = 0;
    windows = { '': { discussions: [] } };
    renderPage();
    expect(tabs()[0]!.textContent).toBe('Open issues (0)');

    openTab(tabs()[1]!);
    expect(tabs()[0]!.textContent).toBe('Open issues (0)');
  });
});

describe('DiscussionsPage: search', () => {
  it('sends the text once typing has paused, not on every key', () => {
    renderPage();
    typeSearch('inv');
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
    expect(lastFirstWindowFilter()).toEqual({ openOnly: true });

    typeSearch('invoice');
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
    expect(lastFirstWindowFilter()).toEqual({ openOnly: true });
    expect(pageCalls().some(variables => 'text' in variables.filter)).toBe(false);

    act(() => vi.advanceTimersByTime(1));
    expect(lastFirstWindowFilter()).toEqual({ openOnly: true, text: 'invoice' });
  });

  it('searches every discussion under All, trimmed', () => {
    renderPage('/charges/discussions?tab=all');
    typeSearch('  invoice 1042 ');
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));

    expect(lastFirstWindowFilter()).toEqual({ text: 'invoice 1042' });
  });

  it('sends no text for a box that was cleared, or holds only spaces', () => {
    renderPage();
    typeSearch('invoice');
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    typeSearch('   ');
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));

    expect(lastFirstWindowFilter()).toEqual({ openOnly: true });
  });

  it('says what was searched when nothing matches', () => {
    windows = { '': { discussions: [] } };
    renderPage();
    expect(container.textContent).toContain('No open issues.');

    typeSearch('invoice');
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(container.textContent).toContain('No open issue mentions “invoice”.');
  });
});

describe('DiscussionsPage: load more', () => {
  it('offers more only while the server has more, and asks after the last cursor', () => {
    windows = {
      '': { discussions: [discussion('first')], hasNextPage: true, endCursor: 'c1', totalCount: 3 },
      c1: {
        discussions: [discussion('second')],
        hasNextPage: true,
        endCursor: 'c2',
        totalCount: 3,
      },
      c2: { discussions: [discussion('third')], totalCount: 3 },
    };
    renderPage();
    expect(container.querySelector('[data-discussions-total]')!.textContent).toBe('3 discussions');
    const loadMore = (): HTMLButtonElement | null =>
      container.querySelector<HTMLButtonElement>('[data-load-more]');

    act(() => loadMore()!.click());
    expect(pageCalls().at(-1)).toMatchObject({ after: 'c1', filter: { openOnly: true } });
    expect(shownIds()).toEqual(['first', 'second']);
    // Only the last window offers it, once.
    expect(container.querySelectorAll('[data-load-more]')).toHaveLength(1);

    act(() => loadMore()!.click());
    expect(pageCalls().at(-1)).toMatchObject({ after: 'c2' });
    expect(shownIds()).toEqual(['first', 'second', 'third']);
    expect(loadMore()).toBeNull();
  });

  it('offers nothing when everything fits in the first window', () => {
    renderPage();

    expect(container.querySelector('[data-load-more]')).toBeNull();
  });
});

describe('DiscussionsPage: results', () => {
  it('links each discussion to its charge', () => {
    renderPage();

    const card = container.querySelector<HTMLElement>('[data-discussion-id="first"]')!;
    const link = card.querySelector<HTMLAnchorElement>('a[data-discussion-charge-link]')!;
    expect(link.getAttribute('href')).toBe(`/charges/${CHARGE_ID}`);
    // Inside the card, above the item, naming the charge it leads to.
    expect(card.firstElementChild).toBe(link);
    expect(link.textContent).toBe('Acme Ltd · Hosting, March · 2026-03-12 · ₪1,200.00Open charge');
    expect(link.getAttribute('aria-label')).toBe(
      'Open charge: Acme Ltd · Hosting, March · 2026-03-12 · ₪1,200.00',
    );
  });

  it('shows a discussion on a document in no charge, without a link', () => {
    windows = { '': { discussions: [discussion('loose', ON_INVOICE)], noCharge: ['loose'] } };
    renderPage();

    const result = container.querySelector('[data-discussion-result]')!;
    expect(result.querySelector('a')).toBeNull();
    expect(result.querySelector('[data-discussion-charge-link]')!.textContent).toBe(
      'Not in a charge',
    );
    expect(result.textContent).toContain('Tax Invoice 1042');
    // It is still a discussion that can be answered and resolved.
    expect(result.querySelector('[data-discussion-reply]')).not.toBeNull();
    expect(result.querySelector('[data-action="resolve"]')).not.toBeNull();
  });

  it('says so when there is nothing yet, and while loading', () => {
    windows = { '': { discussions: [] } };
    renderPage('/charges/discussions?tab=all');
    expect(container.textContent).toContain('No discussions yet.');

    windows = {};
    renderPage();
    expect(container.querySelector('[data-discussion-result]')).toBeNull();
  });
});

describe('DiscussionsPage: changes', () => {
  it('reads the windows again, and tells the header, after a change made here', async () => {
    renderPage();
    expect(refetchMock).not.toHaveBeenCalled();

    resolveMock.mockResolvedValue({ id: 'first' });
    await act(async () => {
      container
        .querySelector<HTMLElement>('[data-discussion-id="first"] [data-action="resolve"]')!
        .click();
    });
    expect(resolveMock).toHaveBeenCalledWith({ discussionId: 'first' });
    expect(changedElsewhere).toHaveBeenCalledTimes(1);
    // The window of the results, and the open count (which listens to the same notice).
    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
    expect(refetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('replies from the result, then reads again', async () => {
    renderPage();
    replyMock.mockResolvedValue({ id: 'first' });

    const replyBox = container.querySelector(
      '[data-discussion-id="first"] [data-discussion-reply]',
    )!;
    writeText(replyBox, 'It is the March invoice.');
    await submit(replyBox);

    expect(replyMock).toHaveBeenCalledWith({
      input: { discussionId: 'first', content: 'It is the March invoice.' },
    });
    expect(changedElsewhere).toHaveBeenCalledTimes(1);
  });

  it('reads nothing again after an action that did not go through', async () => {
    renderPage();
    resolveMock.mockResolvedValue(undefined);

    await act(async () => {
      container
        .querySelector<HTMLElement>('[data-discussion-id="first"] [data-action="resolve"]')!
        .click();
    });
    expect(changedElsewhere).not.toHaveBeenCalled();
    expect(refetchMock).not.toHaveBeenCalled();
  });

  it('keeps the kinds apart: a note lists no resolve action', () => {
    windows = {
      '': { discussions: [discussion('note', { kind: DiscussionKind.Note, isOpen: false })] },
    };
    renderPage('/charges/discussions?tab=all');

    expect(container.querySelector('[data-action="resolve"]')).toBeNull();
  });
});

describe('chargeStripParts', () => {
  it('names a charge with no counterparty, and leaves out what it does not have', () => {
    expect(
      chargeStripParts({
        id: 'charge-2',
        ownerId: 'business-1',
        userDescription: null,
        minEventDate: '2026-03-12',
        totalAmount: null,
        counterparty: null,
      }),
    ).toEqual({ name: 'No counterparty', details: '2026-03-12' });
  });
});
