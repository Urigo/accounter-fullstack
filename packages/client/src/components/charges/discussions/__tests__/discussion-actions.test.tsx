import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscussionContentState,
  DiscussionKind,
  DiscussionViewFieldsFragmentDoc,
  type DiscussionViewFieldsFragment,
} from '../../../../gql/graphql.js';
import { makeFragmentData } from '../../../../gql/index.js';
import {
  canChangeMessage,
  discussionActionsAllowed,
  type DiscussionActions,
} from '../discussion-actions.js';
import { DiscussionView } from '../discussion-view.js';
import {
  BUSINESS_ID,
  discussion,
  discussionMessage,
  MEMBER_ONE,
  MEMBER_TWO,
} from './discussion-fixtures.js';
import { submit, writeText } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RESOLVED = {
  isOpen: false,
  resolvedAt: '2026-03-04T09:00:00.000Z' as unknown as Date,
  resolvedBy: MEMBER_TWO,
};

const NOTE = { kind: DiscussionKind.Note, isOpen: false };

/** The reader started the discussion, and wrote its first message; Member Two replied. */
const AS_STARTER = {
  canChangeKind: true,
  messages: [
    discussionMessage('mine', { isMine: true, content: 'Is this the right invoice?' }),
    discussionMessage('theirs', { author: MEMBER_TWO, content: 'Yes, it is.' }),
  ],
} satisfies Partial<DiscussionViewFieldsFragment>;

/** The reader replied to a discussion Member One started: theirs is the second message. */
const AS_REPLIER = {
  canChangeKind: false,
  messages: [
    discussionMessage('first', { author: MEMBER_ONE, content: 'Is this the right invoice?' }),
    discussionMessage('mine', { author: MEMBER_TWO, isMine: true, content: 'Yes, it is.' }),
  ],
} satisfies Partial<DiscussionViewFieldsFragment>;

/** The reader wrote nothing in it and did not start it. */
const AS_BYSTANDER = {
  canChangeKind: false,
  messages: [
    discussionMessage('first', { content: 'Is this the right invoice?' }),
    discussionMessage('second', { author: MEMBER_TWO, content: 'Yes, it is.' }),
  ],
} satisfies Partial<DiscussionViewFieldsFragment>;

let container: HTMLDivElement;
let root: Root;
let actions: {
  [Key in keyof Omit<DiscussionActions, 'businessId'>]: ReturnType<
    typeof vi.fn<DiscussionActions[Key]>
  >;
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  actions = {
    onResolve: vi.fn<DiscussionActions['onResolve']>(async () => true),
    onReopen: vi.fn<DiscussionActions['onReopen']>(async () => true),
    onSetKind: vi.fn<DiscussionActions['onSetKind']>(async () => true),
    onEditMessage: vi.fn<DiscussionActions['onEditMessage']>(async () => true),
    onRemoveMessage: vi.fn<DiscussionActions['onRemoveMessage']>(async () => true),
  };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

const renderView = (fields: DiscussionViewFieldsFragment, withActions = true): void => {
  act(() =>
    root.render(
      <MemoryRouter>
        <DiscussionView
          data={makeFragmentData(fields, DiscussionViewFieldsFragmentDoc)}
          actions={withActions ? { businessId: BUSINESS_ID, ...actions } : undefined}
        />
      </MemoryRouter>,
    ),
  );
};

/** The actions on the discussion, by name. */
const discussionActionNames = (): string[] =>
  [...container.querySelectorAll('[data-discussion-actions] [data-action]')].map(
    button => button.getAttribute('data-action')!,
  );

/** The actions on one message, by name. */
const messageActionNames = (id: string): string[] =>
  [...container.querySelectorAll(`[data-message-id="${id}"] [data-message-actions] [data-action]`)].map(
    button => button.getAttribute('data-action')!,
  );

const click = async (element: Element | null): Promise<void> => {
  await act(async () => {
    (element as HTMLElement).click();
  });
};

const discussionAction = (name: string): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(`[data-discussion-actions] [data-action="${name}"]`)!;

const messageAction = (id: string, name: string): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(
    `[data-message-id="${id}"] [data-message-actions] [data-action="${name}"]`,
  )!;

const dialog = (): Element | null => document.querySelector('[role="dialog"]');

const dialogButton = (name: string): HTMLButtonElement =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    button => button.textContent === name,
  )!;

describe('which actions the API allows', () => {
  it('lets the starter of an open issue resolve it, turn it into a note, and edit and remove their own message', () => {
    renderView(discussion('d', AS_STARTER));

    expect(discussionActionNames()).toEqual(['resolve', 'change-kind']);
    expect(discussionAction('change-kind').textContent).toBe('Make it a note');
    expect(messageActionNames('mine')).toEqual(['edit', 'remove']);
    expect(messageActionNames('theirs')).toEqual([]);
  });

  it('lets a member who replied resolve the issue and change their own reply, but not the kind', () => {
    renderView(discussion('d', AS_REPLIER));

    expect(discussionActionNames()).toEqual(['resolve']);
    expect(messageActionNames('first')).toEqual([]);
    expect(messageActionNames('mine')).toEqual(['edit', 'remove']);
  });

  it('lets any other member resolve an issue, and nothing more', () => {
    renderView(discussion('d', AS_BYSTANDER));

    expect(discussionActionNames()).toEqual(['resolve']);
    expect(messageActionNames('first')).toEqual([]);
    expect(messageActionNames('second')).toEqual([]);
    expect(container.querySelector('[data-message-actions]')).toBeNull();
  });

  it('offers Reopen, not Resolve, on a resolved issue, to the starter and to anyone else', () => {
    renderView(discussion('d', { ...AS_STARTER, ...RESOLVED }));
    expect(discussionActionNames()).toEqual(['reopen', 'change-kind']);

    renderView(discussion('d', { ...AS_BYSTANDER, ...RESOLVED }));
    expect(discussionActionNames()).toEqual(['reopen']);
  });

  it('offers neither Resolve nor Reopen on a note, and lets only its starter make it an issue', () => {
    renderView(discussion('d', { ...NOTE, ...AS_STARTER }));
    expect(discussionActionNames()).toEqual(['change-kind']);
    expect(discussionAction('change-kind').textContent).toBe('Make it an issue');

    renderView(discussion('d', { ...NOTE, ...AS_BYSTANDER }));
    expect(discussionActionNames()).toEqual([]);
    expect(container.querySelector('[data-discussion-actions]')).toBeNull();
  });

  it('offers no action on a removed message, even the reader’s own', () => {
    renderView(
      discussion('d', {
        ...AS_STARTER,
        messages: [
          discussionMessage('mine', {
            isMine: true,
            content: null,
            contentState: DiscussionContentState.Removed,
            removedAt: '2026-03-02T11:00:00.000Z' as unknown as Date,
          }),
          discussionMessage('later', { isMine: true }),
        ],
      }),
    );

    expect(messageActionNames('mine')).toEqual([]);
    expect(messageActionNames('later')).toEqual(['edit', 'remove']);
  });

  it('offers an assistant-written message to the member it was written for', () => {
    renderView(
      discussion('d', {
        messages: [discussionMessage('written', { isMine: true, byAssistant: true })],
      }),
    );
    expect(messageActionNames('written')).toEqual(['edit', 'remove']);
  });

  it('shows no action at all when the discussion is read-only', () => {
    renderView(discussion('d', AS_STARTER), false);

    expect(container.querySelector('[data-action]')).toBeNull();
    expect(container.querySelectorAll('[data-message-id]')).toHaveLength(2);
  });

  it('decides the same in the pure helpers', () => {
    expect(
      discussionActionsAllowed({ kind: DiscussionKind.Issue, isOpen: true, canChangeKind: true }),
    ).toEqual({ resolve: true, reopen: false, changeKindTo: DiscussionKind.Note });
    expect(
      discussionActionsAllowed({ kind: DiscussionKind.Issue, isOpen: false, canChangeKind: false }),
    ).toEqual({ resolve: false, reopen: true, changeKindTo: null });
    expect(
      discussionActionsAllowed({ kind: DiscussionKind.Note, isOpen: false, canChangeKind: true }),
    ).toEqual({ resolve: false, reopen: false, changeKindTo: DiscussionKind.Issue });

    const shown = { isMine: true, contentState: DiscussionContentState.Shown, removedAt: null };
    expect(canChangeMessage(shown)).toBe(true);
    expect(canChangeMessage({ ...shown, isMine: false })).toBe(false);
    expect(canChangeMessage({ ...shown, contentState: DiscussionContentState.Removed })).toBe(
      false,
    );
    expect(
      canChangeMessage({ ...shown, removedAt: '2026-03-02T11:00:00.000Z' as unknown as Date }),
    ).toBe(false);
  });
});

describe('what each action sends', () => {
  it('resolves the discussion', async () => {
    renderView(discussion('d-1', AS_BYSTANDER));
    await click(discussionAction('resolve'));
    expect(actions.onResolve).toHaveBeenCalledWith('d-1');
  });

  it('reopens the discussion', async () => {
    renderView(discussion('d-2', { ...AS_BYSTANDER, ...RESOLVED }));
    await click(discussionAction('reopen'));
    expect(actions.onReopen).toHaveBeenCalledWith('d-2');
  });

  it('changes the kind to the other one', async () => {
    renderView(discussion('d-3', AS_STARTER));
    await click(discussionAction('change-kind'));
    expect(actions.onSetKind).toHaveBeenCalledWith('d-3', DiscussionKind.Note);

    renderView(discussion('d-4', { ...NOTE, ...AS_STARTER }));
    await click(discussionAction('change-kind'));
    expect(actions.onSetKind).toHaveBeenLastCalledWith('d-4', DiscussionKind.Issue);
  });

  it('ignores a second click while the first is in flight', async () => {
    let finish: (done: boolean) => void = () => undefined;
    actions.onResolve.mockReturnValue(new Promise<boolean>(resolve => (finish = resolve)));
    renderView(discussion('d-1', AS_BYSTANDER));

    await click(discussionAction('resolve'));
    expect(discussionAction('resolve').disabled).toBe(true);
    await click(discussionAction('resolve'));
    expect(actions.onResolve).toHaveBeenCalledTimes(1);

    await act(async () => finish(true));
    expect(discussionAction('resolve').disabled).toBe(false);
  });

  it('opens the edit box with the message text, and sends the trimmed new text', async () => {
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'edit'));

    const form = container.querySelector('[data-message-edit]')!;
    expect(form.querySelector('textarea')!.value).toBe('Is this the right invoice?');

    writeText(form, '  Is this the right credit note?  ');
    await submit(form);

    expect(actions.onEditMessage).toHaveBeenCalledWith('mine', 'Is this the right credit note?');
    // saved: the box closes
    expect(container.querySelector('[data-message-edit]')).toBeNull();
  });

  it('keeps the mentions in the text it opens with and sends', async () => {
    const mention = `@[${MEMBER_TWO.name}](user:${MEMBER_TWO.userId})`;
    renderView(
      discussion('d', {
        messages: [discussionMessage('mine', { isMine: true, content: `${mention} please check` })],
      }),
    );
    await click(messageAction('mine', 'edit'));
    const form = container.querySelector('[data-message-edit]')!;
    expect(form.querySelector('textarea')!.value).toBe(`${mention} please check`);

    writeText(form, `${mention} please check it again`);
    await submit(form);
    expect(actions.onEditMessage).toHaveBeenCalledWith(
      'mine',
      `${mention} please check it again`,
    );
  });

  it('closes the edit box without a request when the text did not change', async () => {
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'edit'));
    await submit(container.querySelector('[data-message-edit]')!);

    expect(actions.onEditMessage).not.toHaveBeenCalled();
    expect(container.querySelector('[data-message-edit]')).toBeNull();
  });

  it('refuses an empty or too long edit with a message, and sends nothing', async () => {
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'edit'));
    const form = container.querySelector('[data-message-edit]')!;

    writeText(form, '   ');
    await submit(form);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe('Write a message first.');

    writeText(form, 'c'.repeat(10_001));
    await submit(form);
    expect(form.querySelector('[role="alert"]')?.textContent).toContain('too long');

    expect(actions.onEditMessage).not.toHaveBeenCalled();
    expect(container.querySelector('[data-message-edit]')).not.toBeNull();
  });

  it('keeps the edit box open when the edit was not saved, with the text typed', async () => {
    actions.onEditMessage.mockResolvedValue(false);
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'edit'));
    const form = container.querySelector('[data-message-edit]')!;
    writeText(form, 'Something else');
    await submit(form);

    expect(actions.onEditMessage).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-message-edit]')).not.toBeNull();
    expect(form.querySelector('textarea')!.value).toBe('Something else');
  });

  it('cancels an edit without sending, and shows the original text again', async () => {
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'edit'));
    writeText(container.querySelector('[data-message-edit]')!, 'Never mind');
    await click(container.querySelector('[data-draft-cancel]'));

    expect(actions.onEditMessage).not.toHaveBeenCalled();
    expect(container.querySelector('[data-message-edit]')).toBeNull();
    expect(container.querySelector('[data-message-id="mine"]')!.textContent).toContain(
      'Is this the right invoice?',
    );
  });

  it('asks before removing, and removes nothing when the user keeps the message', async () => {
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'remove'));

    expect(dialog()?.textContent).toContain('Remove this message?');
    expect(dialog()?.textContent).toContain('cannot be brought back');
    expect(actions.onRemoveMessage).not.toHaveBeenCalled();

    await click(dialogButton('Keep it'));
    expect(actions.onRemoveMessage).not.toHaveBeenCalled();
  });

  it('removes the message once the user confirms, and only once', async () => {
    renderView(discussion('d', AS_STARTER));
    await click(messageAction('mine', 'remove'));
    const confirm = dialogButton('Remove message');
    await click(confirm);
    await click(confirm);

    expect(actions.onRemoveMessage).toHaveBeenCalledTimes(1);
    expect(actions.onRemoveMessage).toHaveBeenCalledWith('mine');
  });
});
