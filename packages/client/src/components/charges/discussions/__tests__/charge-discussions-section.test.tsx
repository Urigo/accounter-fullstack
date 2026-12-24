import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscussionContentState,
  DiscussionKind,
  DiscussionViewFieldsFragmentDoc,
  type DiscussionViewFieldsFragment,
} from '../../../../gql/graphql.js';
import { makeFragmentData } from '../../../../gql/index.js';
import {
  ChargeDiscussionsSection,
  type ChargeDiscussionsSummary,
} from '../charge-discussions-section.js';
import { onDiscussionsChanged } from '../discussion-changes.js';
import type { DiscussionItemOption } from '../discussion-items.js';
import { DiscussionView } from '../discussion-view.js';
import {
  BUSINESS_ID,
  CHARGE_ID,
  discussion,
  discussionMessage,
  FORMER_MEMBER,
  MEMBER_TWO,
  ON_INVOICE,
  ON_TRANSACTION,
} from './discussion-fixtures.js';
import { chooseOption, submit, writeText } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type QueryOptions = { variables: Record<string, unknown>; pause?: boolean };

const {
  useQueryMock,
  refetchMock,
  startMock,
  replyMock,
  resolveMock,
  reopenMock,
  setKindMock,
  editMock,
  removeMock,
} = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: QueryOptions) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
  startMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  replyMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  resolveMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  reopenMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  setKindMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  editMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  removeMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));
vi.mock('../../../../hooks/use-start-discussion.js', () => ({
  useStartDiscussion: () => ({ fetching: false, startDiscussion: startMock }),
}));
vi.mock('../../../../hooks/use-reply-to-discussion.js', () => ({
  useReplyToDiscussion: () => ({ fetching: false, replyToDiscussion: replyMock }),
}));

vi.mock('../../../../hooks/use-resolve-discussion.js', () => ({
  useResolveDiscussion: () => ({ fetching: false, resolveDiscussion: resolveMock }),
}));
vi.mock('../../../../hooks/use-reopen-discussion.js', () => ({
  useReopenDiscussion: () => ({ fetching: false, reopenDiscussion: reopenMock }),
}));
vi.mock('../../../../hooks/use-set-discussion-kind.js', () => ({
  useSetDiscussionKind: () => ({ fetching: false, setDiscussionKind: setKindMock }),
}));
vi.mock('../../../../hooks/use-edit-discussion-message.js', () => ({
  useEditDiscussionMessage: () => ({ fetching: false, editDiscussionMessage: editMock }),
}));
vi.mock('../../../../hooks/use-remove-discussion-message.js', () => ({
  useRemoveDiscussionMessage: () => ({ fetching: false, removeDiscussionMessage: removeMock }),
}));

type QueryState = { data?: unknown; fetching?: boolean; error?: unknown };

const answer = (state: QueryState): void => {
  useQueryMock.mockReturnValue([{ fetching: false, ...state }, refetchMock]);
};

const withDiscussions = (discussions: DiscussionViewFieldsFragment[]): QueryState => ({
  data: { charge: { __typename: 'CommonCharge', id: CHARGE_ID, discussions } },
});

const onChange = vi.fn<() => void>();

const ITEMS: DiscussionItemOption[] = [
  { key: 'charge', label: 'The charge', item: { chargeId: CHARGE_ID } },
  { key: 'document:doc-1', label: 'Tax Invoice 1042', item: { documentId: 'doc-1' } },
];

let container: HTMLDivElement;
let root: Root;
/** Stands for the header's count: told whenever a discussion changed. */
const changedElsewhere = vi.fn<() => void>();
let stopListening: () => void;

beforeEach(() => {
  changedElsewhere.mockReset();
  stopListening = onDiscussionsChanged(changedElsewhere);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  refetchMock.mockReset();
  startMock.mockReset();
  replyMock.mockReset();
  resolveMock.mockReset();
  reopenMock.mockReset();
  setKindMock.mockReset();
  editMock.mockReset();
  removeMock.mockReset();
  onChange.mockReset();
  onClearItem.mockReset();
});

afterEach(() => {
  stopListening();
  act(() => root.unmount());
  container.remove();
});

const onClearItem = vi.fn<() => void>();

const renderSection = (summary: ChargeDiscussionsSummary, itemKey: string | null = null): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <ChargeDiscussionsSection
          chargeId={CHARGE_ID}
          businessId={BUSINESS_ID}
          summary={summary}
          items={ITEMS}
          itemKey={itemKey}
          onClearItem={onClearItem}
          onChange={onChange}
        />
      </MemoryRouter>,
    ),
  );

const shownIds = (): string[] =>
  [
    ...container.querySelectorAll<HTMLElement>(
      '[role="tabpanel"]:not([hidden]) [data-discussion-id]',
    ),
  ].map(element => element.dataset['discussionId']!);

const selectTab = (name: string): void => {
  const tab = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(element =>
    element.textContent?.startsWith(name),
  )!;
  act(() => {
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
};

describe('ChargeDiscussionsSection filtered to one item (V1 to V3)', () => {
  // The invoice of the section's items (`document:doc-1`).
  const ON_DOC_1 = { ...ON_INVOICE, onDocument: { ...ON_INVOICE.onDocument!, id: 'doc-1' } };
  const ALL = [
    discussion('on-charge', { kind: DiscussionKind.Note, isOpen: false }),
    discussion('on-invoice-open', ON_DOC_1),
    discussion('on-invoice-note', { ...ON_DOC_1, kind: DiscussionKind.Note, isOpen: false }),
    discussion('on-transaction', ON_TRANSACTION),
    // A document that is gone: its discussion moved up to the charge, with a label.
    discussion('on-removed', { onCharge: null, removedItemLabel: 'Invoice 7' }),
  ];

  it('lists only the discussions on that item, and says which item it is', () => {
    answer(withDiscussions(ALL));
    renderSection({ total: 5, open: 2 }, 'document:doc-1');

    const filter = container.querySelector('[data-discussions-item-filter]')!;
    expect(filter.textContent).toContain('Tax Invoice 1042');
    selectTab('All');
    expect(shownIds()).toEqual(['on-invoice-open', 'on-invoice-note']);
    expect(container.querySelector('[role="tab"]')?.textContent).toBe('Open (1)');
  });

  it('lists a transaction’s discussions by its key too', () => {
    answer(withDiscussions(ALL));
    renderSection({ total: 5, open: 2 }, 'transaction:transaction-1');

    expect(shownIds()).toEqual(['on-transaction']);
  });

  it('shows every discussion of the charge, and no filter line, without an item', () => {
    answer(withDiscussions(ALL));
    renderSection({ total: 5, open: 2 });

    expect(container.querySelector('[data-discussions-item-filter]')).toBeNull();
    selectTab('All');
    expect(shownIds()).toHaveLength(5);
  });

  it('asks for every discussion again from the filter line', () => {
    answer(withDiscussions(ALL));
    renderSection({ total: 5, open: 2 }, 'document:doc-1');

    act(() => {
      [...container.querySelectorAll<HTMLButtonElement>('[data-discussions-item-filter] button')]
        .find(button => button.textContent === 'Show all')!
        .click();
    });

    expect(onClearItem).toHaveBeenCalledTimes(1);
  });

  it('opens an item with no open issue on its notes and resolved issues', () => {
    answer(withDiscussions(ALL));
    renderSection({ total: 5, open: 2 });
    selectTab('Open');

    // The counter of a row with only a note: the open tab would be empty.
    renderSection({ total: 5, open: 2 }, 'document:doc-quiet');
    expect(container.textContent).toContain('No discussions on this item.');
  });

  it('starts a discussion on that item by default', async () => {
    answer(withDiscussions(ALL));
    renderSection({ total: 5, open: 2 }, 'document:doc-1');

    expect(container.querySelector<HTMLSelectElement>('[data-composer-item]')!.value).toBe(
      'document:doc-1',
    );
  });
});

describe('ChargeDiscussionsSection', () => {
  it('fetches nothing and shows only the composer when the charge has no discussions', () => {
    answer({});
    renderSection({ total: 0, open: 0 });

    expect(useQueryMock).toHaveBeenCalled();
    for (const [options] of useQueryMock.mock.calls) {
      expect(options.pause).toBe(true);
    }
    expect(container.querySelector('[data-discussion-composer]')).not.toBeNull();
    expect(container.querySelector('[role="tab"]')).toBeNull();
    expect(container.querySelector('[data-discussion-id]')).toBeNull();
  });

  it('fetches the discussions of the charge when it has some, with a spinner meanwhile', () => {
    answer({ fetching: true });
    renderSection({ total: 1, open: 0 });

    const [options] = useQueryMock.mock.calls.at(-1)!;
    expect(options.pause).toBe(false);
    expect(options.variables).toEqual({ chargeId: CHARGE_ID });
    expect(container.querySelector('[data-discussion-id]')).toBeNull();
    expect(container.querySelector('[data-discussion-composer]')).not.toBeNull();
  });

  it('says so when the discussions cannot be loaded', () => {
    answer({ error: new Error('network') });
    renderSection({ total: 2, open: 1 });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Could not load the discussions of this charge.',
    );
    expect(container.querySelector('[data-discussion-composer]')).not.toBeNull();
  });

  it('opens on the open issues, and lists every discussion under All, open issues first', () => {
    answer(
      withDiscussions([
        discussion('note', { kind: DiscussionKind.Note, isOpen: false }),
        discussion('resolved', {
          isOpen: false,
          resolvedAt: '2026-03-04T09:00:00.000Z' as unknown as Date,
          resolvedBy: MEMBER_TWO,
        }),
        discussion('open'),
      ]),
    );
    renderSection({ total: 3, open: 1 });

    expect(shownIds()).toEqual(['open']);
    const tabs = [...container.querySelectorAll('[role="tab"]')].map(tab => tab.textContent);
    expect(tabs).toEqual(['Open (1)', 'All (3)']);

    selectTab('All');
    expect(shownIds()).toEqual(['open', 'note', 'resolved']);
  });

  it('opens on All when nothing is open, and says when there are no open issues', () => {
    answer(withDiscussions([discussion('note', { kind: DiscussionKind.Note, isOpen: false })]));
    renderSection({ total: 1, open: 0 });

    expect(shownIds()).toEqual(['note']);
    selectTab('Open');
    expect(shownIds()).toEqual([]);
    expect(container.textContent).toContain('No open issues on this charge.');
  });

  it('reads the discussions again when the summary changes, and only then', () => {
    answer(withDiscussions([discussion('open')]));
    renderSection({ total: 1, open: 1 });
    renderSection({ total: 1, open: 1 });
    expect(refetchMock).not.toHaveBeenCalled();

    renderSection({ total: 2, open: 1 });
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).toHaveBeenCalled();
  });
});

describe('ChargeDiscussionsSection: writing', () => {
  it('starts a discussion on the picked item, then has the charge read again', async () => {
    answer({});
    startMock.mockResolvedValue({ id: 'new', kind: DiscussionKind.Issue });
    renderSection({ total: 0, open: 0 });

    const form = container.querySelector('[data-discussion-composer]')!;
    chooseOption(
      container.querySelector<HTMLSelectElement>('[data-composer-item]')!,
      'document:doc-1',
    );
    act(() =>
      container
        .querySelector<HTMLButtonElement>(`[data-composer-kind="${DiscussionKind.Issue}"]`)!
        .click(),
    );
    writeText(form, 'Is this the right invoice?');
    await submit(form);

    expect(startMock).toHaveBeenCalledWith({
      input: {
        item: { documentId: 'doc-1' },
        kind: DiscussionKind.Issue,
        content: 'Is this the right invoice?',
      },
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    // The new count, not this call, brings the discussions in: a charge with none fetches nothing.
    expect(refetchMock).not.toHaveBeenCalled();
    // The header's count of open issues is told too.
    expect(changedElsewhere).toHaveBeenCalledTimes(1);
  });

  it('does not read anything again when the discussion was not started', async () => {
    answer({});
    startMock.mockResolvedValue(undefined);
    renderSection({ total: 0, open: 0 });

    const form = container.querySelector('[data-discussion-composer]')!;
    writeText(form, 'Will fail');
    await submit(form);

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    expect(changedElsewhere).not.toHaveBeenCalled();
    expect(form.querySelector('textarea')!.value).toBe('Will fail');
  });

  it('sends a reply to its own discussion, then reads the discussions and the charge again', async () => {
    answer(withDiscussions([discussion('first'), discussion('second')]));
    replyMock.mockResolvedValue({ id: 'second' });
    renderSection({ total: 2, open: 2 });

    const replyBox = container.querySelector(
      '[data-discussion-id="second"] [data-discussion-reply]',
    )!;
    writeText(replyBox, 'Looks right to me.');
    await submit(replyBox);

    expect(replyMock).toHaveBeenCalledWith({
      input: { discussionId: 'second', content: 'Looks right to me.' },
    });
    // A reply changes no count, so the discussions are read again explicitly.
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('puts a reply box under every discussion', () => {
    answer(withDiscussions([discussion('a'), discussion('b')]));
    renderSection({ total: 2, open: 2 });

    expect(container.querySelectorAll('[data-discussion-id] [data-discussion-reply]')).toHaveLength(
      2,
    );
  });

  it('reads nothing again after a reply that was not added', async () => {
    answer(withDiscussions([discussion('a')]));
    replyMock.mockResolvedValue(undefined);
    renderSection({ total: 1, open: 1 });

    const replyBox = container.querySelector('[data-discussion-reply]')!;
    writeText(replyBox, 'Hello');
    await submit(replyBox);

    expect(refetchMock).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ChargeDiscussionsSection: actions', () => {
  const MINE = { isMine: true, content: 'Is this the right invoice?' };
  const mineIn = (id: string): ReturnType<typeof discussion> =>
    discussion(id, {
      canChangeKind: true,
      messages: [discussionMessage(`${id}-m1`, MINE)],
    });

  const click = async (selector: string): Promise<void> => {
    await act(async () => {
      container.querySelector<HTMLElement>(selector)!.click();
    });
  };

  const expectReadAgain = (): void => {
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
    // Resolving, replying, editing and the rest tell the header's count as well.
    expect(changedElsewhere).toHaveBeenCalledTimes(1);
  };

  it('resolves the discussion it was clicked on, then reads the discussions and the charge again', async () => {
    answer(withDiscussions([discussion('first'), discussion('second')]));
    resolveMock.mockResolvedValue({ id: 'second' });
    renderSection({ total: 2, open: 2 });

    await click('[data-discussion-id="second"] [data-action="resolve"]');

    expect(resolveMock).toHaveBeenCalledWith({ discussionId: 'second' });
    expectReadAgain();
  });

  it('reopens a resolved issue, then reads again', async () => {
    answer(
      withDiscussions([
        discussion('done', {
          isOpen: false,
          resolvedAt: '2026-03-04T09:00:00.000Z' as unknown as Date,
          resolvedBy: MEMBER_TWO,
        }),
      ]),
    );
    reopenMock.mockResolvedValue({ id: 'done' });
    renderSection({ total: 1, open: 0 });

    await click('[data-action="reopen"]');

    expect(reopenMock).toHaveBeenCalledWith({ discussionId: 'done' });
    expectReadAgain();
  });

  it('changes the kind, then reads again even though the counts may stay as they were', async () => {
    answer(withDiscussions([mineIn('d')]));
    setKindMock.mockResolvedValue({ id: 'd' });
    renderSection({ total: 1, open: 1 });

    await click('[data-action="change-kind"]');

    expect(setKindMock).toHaveBeenCalledWith({ discussionId: 'd', kind: DiscussionKind.Note });
    expectReadAgain();
  });

  it('sends the edited text of a message, then reads again', async () => {
    answer(withDiscussions([mineIn('d')]));
    editMock.mockResolvedValue({ id: 'd' });
    renderSection({ total: 1, open: 1 });

    await click('[data-action="edit"]');
    const form = container.querySelector('[data-message-edit]')!;
    writeText(form, 'Is this the right credit note?');
    await submit(form);

    expect(editMock).toHaveBeenCalledWith({
      messageId: 'd-m1',
      content: 'Is this the right credit note?',
    });
    expectReadAgain();
  });

  it('removes a message only after the user confirms, then reads again', async () => {
    answer(withDiscussions([mineIn('d')]));
    removeMock.mockResolvedValue({ id: 'd' });
    renderSection({ total: 1, open: 1 });

    await click('[data-action="remove"]');
    expect(removeMock).not.toHaveBeenCalled();

    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
        .find(button => button.textContent === 'Remove message')!
        .click();
    });

    expect(removeMock).toHaveBeenCalledWith({ messageId: 'd-m1' });
    expectReadAgain();
  });

  it('reads nothing again after an action that did not go through', async () => {
    answer(withDiscussions([mineIn('d')]));
    resolveMock.mockResolvedValue(undefined);
    renderSection({ total: 1, open: 1 });

    await click('[data-action="resolve"]');

    expect(resolveMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('DiscussionView', () => {
  const renderView = (fields: DiscussionViewFieldsFragment): HTMLElement => {
    act(() =>
      root.render(
        <MemoryRouter>
          <DiscussionView data={makeFragmentData(fields, DiscussionViewFieldsFragmentDoc)} />
        </MemoryRouter>,
      ),
    );
    return container.querySelector<HTMLElement>('[data-discussion-id]')!;
  };

  const item = (): string | null | undefined =>
    container.querySelector('[data-discussion-item]')?.textContent;

  it('names the item it is on: the charge, a document, a transaction', () => {
    renderView(discussion('d'));
    expect(item()).toBe('The charge');

    renderView(discussion('d', ON_INVOICE));
    expect(item()).toBe('Tax Invoice 1042 · 2026-03-01');

    renderView(discussion('d', ON_TRANSACTION));
    expect(item()).toBe('Transaction · 2026-03-03 · -1,000.00 ₪ · Bank transfer');
  });

  it('names a deleted document by the label the server kept', () => {
    renderView(discussion('d', { removedItemLabel: 'Receipt 77 of 2026-02-01' }));
    expect(item()).toBe('Receipt 77 of 2026-02-01 (deleted)');
  });

  it('shows the kind, and the state of an issue only', () => {
    renderView(discussion('d'));
    expect(container.querySelector('[data-discussion-kind]')?.textContent).toBe('Issue');
    expect(
      container.querySelector('[data-discussion-state]')?.getAttribute('data-discussion-state'),
    ).toBe('open');

    renderView(discussion('d', { kind: DiscussionKind.Note, isOpen: false }));
    expect(container.querySelector('[data-discussion-kind]')?.textContent).toBe('Note');
    expect(container.querySelector('[data-discussion-state]')).toBeNull();
  });

  it('keeps a resolved issue with its messages, and says who resolved it', () => {
    renderView(
      discussion('d', {
        isOpen: false,
        resolvedAt: '2026-03-04T09:00:00.000Z' as unknown as Date,
        resolvedBy: FORMER_MEMBER,
        messages: [discussionMessage('m1'), discussionMessage('m2', { author: MEMBER_TWO })],
      }),
    );
    expect(
      container.querySelector('[data-discussion-state]')?.getAttribute('data-discussion-state'),
    ).toBe('resolved');
    expect(container.querySelector('[data-discussion-resolved-by]')?.textContent).toContain(
      'Resolved by Former Member (former member)',
    );
    expect(container.querySelectorAll('[data-message-id]')).toHaveLength(2);
  });

  it('marks an edited message, a removed one without its text, and withheld text', () => {
    renderView(
      discussion('d', {
        messages: [
          discussionMessage('edited', {
            content: 'Corrected text',
            editedAt: '2026-03-02T10:00:00.000Z' as unknown as Date,
          }),
          discussionMessage('removed', {
            content: null,
            contentState: DiscussionContentState.Removed,
            removedAt: '2026-03-02T11:00:00.000Z' as unknown as Date,
          }),
          discussionMessage('withheld', {
            content: null,
            contentState: DiscussionContentState.Withheld,
            byAssistant: true,
          }),
        ],
      }),
    );
    const message = (id: string): HTMLElement =>
      container.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;

    expect(message('edited').querySelector('[data-message-edited]')?.textContent).toBe('(edited)');
    expect(message('edited').textContent).toContain('Corrected text');

    expect(message('removed').querySelector('[data-message-removed]')).not.toBeNull();
    expect(message('removed').querySelector('[data-message-edited]')).toBeNull();

    expect(message('withheld').querySelector('[data-message-withheld]')).not.toBeNull();
  });

  it('marks a message an assistant wrote, under its member', () => {
    renderView(
      discussion('d', {
        messages: [
          discussionMessage('by-assistant', { byAssistant: true, author: MEMBER_TWO }),
          discussionMessage('by-member'),
        ],
      }),
    );
    const byAssistant = container.querySelector('[data-message-id="by-assistant"]')!;
    expect(byAssistant.querySelector('[data-assistant-mark]')?.textContent).toBe('via assistant');
    expect(byAssistant.textContent).toContain('Member Two');
    expect(
      container.querySelector('[data-message-id="by-member"] [data-assistant-mark]'),
    ).toBeNull();
  });

  it('renders the message text with its links and mentions', () => {
    renderView(
      discussion('d', {
        messages: [
          discussionMessage('m1', {
            content: `Ask @[${MEMBER_TWO.name}](user:${MEMBER_TWO.userId}) about https://example.com/x`,
          }),
        ],
      }),
    );
    expect(container.querySelector('[data-mention]')?.textContent).toBe('@Member Two');
    expect(container.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
