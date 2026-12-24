import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscussionKind,
  DiscussionViewFieldsFragmentDoc,
  DocumentType,
  type DiscussionViewFieldsFragment,
} from '../../../../gql/graphql.js';
import { makeFragmentData } from '../../../../gql/index.js';
import { onDiscussionsChanged } from '../discussion-changes.js';
import { ItemDiscussionsDialog, type DiscussionTarget } from '../item-discussions-dialog.js';
import {
  BUSINESS_ID,
  discussion,
  discussionMessage,
  MEMBER_TWO,
  ON_INVOICE,
  ON_TRANSACTION,
} from './discussion-fixtures.js';
import { submit, writeText } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type QueryOptions = {
  query: unknown;
  variables: Record<string, unknown>;
  pause?: boolean;
};

const { useQueryMock, refetchMock, startMock, replyMock, resolveMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: QueryOptions) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
  startMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  replyMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  resolveMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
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

const mask = (item: DiscussionViewFieldsFragment) => ({
  id: item.id,
  isOpen: item.isOpen,
  ...makeFragmentData(item, DiscussionViewFieldsFragmentDoc),
});

type Answer = { document?: unknown; transaction?: unknown; fetching?: boolean; error?: unknown };

/** What each of the dialog's two queries returns: the paused one is never asked. */
const answer = ({ document, transaction, fetching = false, error }: Answer): void => {
  useQueryMock.mockImplementation(({ query }) => [
    {
      fetching,
      error,
      data:
        query === 'ItemDiscussionsDialogDocumentQuery'
          ? document && { documentById: document }
          : transaction && { transactionsByIDs: [transaction] },
    },
    refetchMock,
  ]);
};

const documentWith = (discussions: DiscussionViewFieldsFragment[]) => ({
  id: 'document-1',
  ownerId: BUSINESS_ID,
  documentType: DocumentType.Invoice,
  serialNumber: '1042',
  date: '2026-03-01',
  discussions: discussions.map(mask),
});

const transactionWith = (discussions: DiscussionViewFieldsFragment[]) => ({
  id: 'transaction-1',
  ownerId: BUSINESS_ID,
  eventDate: '2026-03-03',
  sourceDescription: 'Bank transfer',
  amount: { formatted: '-1,000.00 ₪' },
  discussions: discussions.map(mask),
});

const onClose = vi.fn<() => void>();
const onChange = vi.fn<() => void>();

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
  for (const mock of [useQueryMock, refetchMock, startMock, replyMock, resolveMock]) {
    mock.mockReset();
  }
  onClose.mockReset();
  onChange.mockReset();
});

afterEach(() => {
  stopListening();
  act(() => root.unmount());
  container.remove();
});

const renderDialog = (target: DiscussionTarget | null): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <ItemDiscussionsDialog target={target} onClose={onClose} onChange={onChange} />
      </MemoryRouter>,
    ),
  );

const DOCUMENT: DiscussionTarget = { kind: 'document', id: 'document-1' };
const TRANSACTION: DiscussionTarget = { kind: 'transaction', id: 'transaction-1' };

// The dialog is a portal: it is in the page, not in the container.
const dialog = (): HTMLElement | null => document.body.querySelector('[role="dialog"]');
const shownIds = (): string[] =>
  [
    ...document.body.querySelectorAll<HTMLElement>(
      '[role="tabpanel"]:not([hidden]) [data-discussion-id]',
    ),
  ].map(element => element.dataset['discussionId']!);

describe('ItemDiscussionsDialog', () => {
  it('shows nothing, and fetches nothing, while it is closed', () => {
    answer({});
    renderDialog(null);

    expect(dialog()).toBeNull();
    expect(useQueryMock).not.toHaveBeenCalled();
  });

  it('shows the discussions of a document, open issues first, with the composer fixed to it', () => {
    answer({
      document: documentWith([
        discussion('note', { ...ON_INVOICE, kind: DiscussionKind.Note, isOpen: false }),
        discussion('open', ON_INVOICE),
      ]),
    });
    renderDialog(DOCUMENT);

    // Only the document's own query is asked, and only for this document.
    const asked = useQueryMock.mock.calls.map(([options]) => options);
    expect(
      asked.find(options => options.query === 'ItemDiscussionsDialogDocumentQuery')?.pause,
    ).toBe(false);
    expect(asked.find(options => options.query === 'ItemDiscussionsDialogDocumentQuery')?.variables).toEqual({
      documentId: 'document-1',
    });
    expect(asked.find(options => options.query === 'ItemDiscussionsDialogTransactionQuery')?.pause).toBe(
      true,
    );

    expect(dialog()!.textContent).toContain('Tax Invoice 1042');
    expect(shownIds()).toEqual(['open']);
    expect(
      [...dialog()!.querySelectorAll('[role="tab"]')].map(tab => tab.textContent),
    ).toEqual(['Open (1)', 'All (2)']);
    // The item is fixed: no picker. The kind toggle stays.
    expect(dialog()!.querySelector('[data-composer-item]')).toBeNull();
    expect(dialog()!.querySelectorAll('[data-composer-kind]')).toHaveLength(2);
  });

  it('shows the discussions of a transaction, asked for by its id', () => {
    answer({ transaction: transactionWith([discussion('on-tx', ON_TRANSACTION)]) });
    renderDialog(TRANSACTION);

    const asked = useQueryMock.mock.calls.map(([options]) => options);
    expect(asked.find(options => options.query === 'ItemDiscussionsDialogTransactionQuery')).toMatchObject({
      variables: { transactionIds: ['transaction-1'] },
      pause: false,
    });
    expect(shownIds()).toEqual(['on-tx']);
    expect(dialog()!.textContent).toContain('Bank transfer');
  });

  it('shows only the composer for an item with no discussions', () => {
    answer({ transaction: transactionWith([]) });
    renderDialog(TRANSACTION);

    expect(dialog()!.querySelector('[data-discussion-composer]')).not.toBeNull();
    expect(dialog()!.querySelector('[role="tab"]')).toBeNull();
    expect(dialog()!.querySelector('[data-discussion-id]')).toBeNull();
  });

  it('opens on All for an item with only notes and resolved issues', () => {
    answer({
      document: documentWith([
        discussion('note', { ...ON_INVOICE, kind: DiscussionKind.Note, isOpen: false }),
      ]),
    });
    renderDialog(DOCUMENT);

    expect(shownIds()).toEqual(['note']);
  });

  it('says so while loading, and when the discussions cannot be loaded', () => {
    answer({ fetching: true });
    renderDialog(DOCUMENT);
    expect(dialog()!.querySelector('[data-discussion-composer]')).toBeNull();
    expect(dialog()!.querySelector('[role="alert"]')).toBeNull();

    answer({ error: new Error('network') });
    renderDialog({ kind: 'document', id: 'document-2' });
    expect(dialog()!.querySelector('[role="alert"]')?.textContent).toBe(
      'Could not load the discussions of this document.',
    );
  });

  it('closes from the dialog', () => {
    answer({ document: documentWith([]) });
    renderDialog(DOCUMENT);

    act(() => {
      document.body
        .querySelector<HTMLButtonElement>('[role="dialog"] button[class*="absolute"]')
        ?.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ItemDiscussionsDialog: a document with no charge', () => {
  // The document is in no charge: its discussions are on the document alone, and the dialog is
  // the only place they are shown.
  const NO_CHARGE = { ...ON_INVOICE, onCharge: null };

  it('starts a discussion on the document, then reads the discussions and the row again', async () => {
    answer({ document: documentWith([discussion('existing', NO_CHARGE)]) });
    startMock.mockResolvedValue({ id: 'new', kind: DiscussionKind.Issue });
    renderDialog(DOCUMENT);

    const form = dialog()!.querySelector('[data-discussion-composer]')!;
    act(() =>
      form
        .querySelector<HTMLButtonElement>(`[data-composer-kind="${DiscussionKind.Issue}"]`)!
        .click(),
    );
    writeText(form, 'Which charge does this belong to?');
    await submit(form);

    expect(startMock).toHaveBeenCalledWith({
      input: {
        item: { documentId: 'document-1' },
        kind: DiscussionKind.Issue,
        content: 'Which charge does this belong to?',
      },
    });
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
    // The header's count of open issues is told too.
    expect(changedElsewhere).toHaveBeenCalledTimes(1);
  });

  it('starts a discussion on the transaction when it is one', async () => {
    answer({ transaction: transactionWith([]) });
    startMock.mockResolvedValue({ id: 'new', kind: DiscussionKind.Note });
    renderDialog(TRANSACTION);

    const form = dialog()!.querySelector('[data-discussion-composer]')!;
    writeText(form, 'Paid twice by mistake.');
    await submit(form);

    expect(startMock).toHaveBeenCalledWith({
      input: {
        item: { transactionId: 'transaction-1' },
        kind: DiscussionKind.Note,
        content: 'Paid twice by mistake.',
      },
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('reads nothing again when the discussion was not started', async () => {
    answer({ document: documentWith([]) });
    startMock.mockResolvedValue(undefined);
    renderDialog(DOCUMENT);

    const form = dialog()!.querySelector('[data-discussion-composer]')!;
    writeText(form, 'Will fail');
    await submit(form);

    expect(refetchMock).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(changedElsewhere).not.toHaveBeenCalled();
  });

  it('replies and resolves with the section’s actions, reading the discussions and the row again', async () => {
    answer({
      document: documentWith([
        discussion('first', {
          ...NO_CHARGE,
          messages: [discussionMessage('m1', { author: MEMBER_TWO })],
        }),
      ]),
    });
    replyMock.mockResolvedValue({ id: 'first' });
    resolveMock.mockResolvedValue({ id: 'first' });
    renderDialog(DOCUMENT);

    const replyBox = dialog()!.querySelector('[data-discussion-id="first"] [data-discussion-reply]')!;
    writeText(replyBox, 'It is the March invoice.');
    await submit(replyBox);
    expect(replyMock).toHaveBeenCalledWith({
      input: { discussionId: 'first', content: 'It is the March invoice.' },
    });
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    await act(async () => {
      dialog()!.querySelector<HTMLElement>('[data-action="resolve"]')!.click();
    });
    expect(resolveMock).toHaveBeenCalledWith({ discussionId: 'first' });
    expect(refetchMock).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(changedElsewhere).toHaveBeenCalledTimes(2);
  });
});
