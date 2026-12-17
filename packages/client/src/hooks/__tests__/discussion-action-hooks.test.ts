import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscussionKind,
  EditDiscussionMessageDocument,
  RemoveDiscussionMessageDocument,
  ReopenDiscussionDocument,
  ResolveDiscussionDocument,
  SetDiscussionKindDocument,
} from '../../gql/graphql.js';
import { useEditDiscussionMessage } from '../use-edit-discussion-message.js';
import { useRemoveDiscussionMessage } from '../use-remove-discussion-message.js';
import { useReopenDiscussion } from '../use-reopen-discussion.js';
import { useResolveDiscussion } from '../use-resolve-discussion.js';
import { useSetDiscussionKind } from '../use-set-discussion-kind.js';

const { toastMock, useMutationMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  }),
  useMutationMock: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useMutation: useMutationMock,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const DISCUSSION_ID = '0193a1b2-0000-7000-8000-0000000000d1';
const MESSAGE_ID = '0193a1b2-0000-7000-8000-0000000000e1';

let root: Root | null = null;

/** Renders a hook, with `mutate` behind its `useMutation`, and hands back what it returned. */
async function renderHook<T>(useHook: () => T, mutate: ReturnType<typeof vi.fn>): Promise<() => T> {
  useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
  let latest: T | undefined;
  function Harness(): null {
    latest = useHook();
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(Harness));
  });
  return () => latest as T;
}

const answers = (field: string) =>
  vi.fn().mockResolvedValue({ data: { [field]: { id: DISCUSSION_ID } } });

describe('the discussion action hooks', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  it('resolve sends resolveDiscussion with the discussion id', async () => {
    const mutate = answers('resolveDiscussion');
    const hook = await renderHook(useResolveDiscussion, mutate);

    let result: unknown;
    await act(async () => {
      result = await hook().resolveDiscussion({ discussionId: DISCUSSION_ID });
    });

    expect(useMutationMock).toHaveBeenCalledWith(ResolveDiscussionDocument);
    expect(mutate).toHaveBeenCalledWith({ discussionId: DISCUSSION_ID }, undefined);
    expect(result).toEqual({ id: DISCUSSION_ID });
  });

  it('reopen sends reopenDiscussion with the discussion id', async () => {
    const mutate = answers('reopenDiscussion');
    const hook = await renderHook(useReopenDiscussion, mutate);

    await act(async () => {
      await hook().reopenDiscussion({ discussionId: DISCUSSION_ID });
    });

    expect(useMutationMock).toHaveBeenCalledWith(ReopenDiscussionDocument);
    expect(mutate).toHaveBeenCalledWith({ discussionId: DISCUSSION_ID }, undefined);
  });

  it('set kind sends setDiscussionKind with the id and the kind', async () => {
    const mutate = answers('setDiscussionKind');
    const hook = await renderHook(useSetDiscussionKind, mutate);

    await act(async () => {
      await hook().setDiscussionKind({ discussionId: DISCUSSION_ID, kind: DiscussionKind.Note });
    });

    expect(useMutationMock).toHaveBeenCalledWith(SetDiscussionKindDocument);
    expect(mutate).toHaveBeenCalledWith(
      { discussionId: DISCUSSION_ID, kind: DiscussionKind.Note },
      undefined,
    );
  });

  it('edit sends editDiscussionMessage with the message id and the text', async () => {
    const mutate = answers('editDiscussionMessage');
    const hook = await renderHook(useEditDiscussionMessage, mutate);

    await act(async () => {
      await hook().editDiscussionMessage({ messageId: MESSAGE_ID, content: 'New text' });
    });

    expect(useMutationMock).toHaveBeenCalledWith(EditDiscussionMessageDocument);
    expect(mutate).toHaveBeenCalledWith({ messageId: MESSAGE_ID, content: 'New text' }, undefined);
  });

  it('remove sends removeDiscussionMessage with the message id', async () => {
    const mutate = answers('removeDiscussionMessage');
    const hook = await renderHook(useRemoveDiscussionMessage, mutate);

    await act(async () => {
      await hook().removeDiscussionMessage({ messageId: MESSAGE_ID });
    });

    expect(useMutationMock).toHaveBeenCalledWith(RemoveDiscussionMessageDocument);
    expect(mutate).toHaveBeenCalledWith({ messageId: MESSAGE_ID }, undefined);
  });

  it('none of them blocks a repeat with identical variables', async () => {
    const resolveMutate = answers('resolveDiscussion');
    const resolveHook = await renderHook(useResolveDiscussion, resolveMutate);
    await act(async () => {
      await resolveHook().resolveDiscussion({ discussionId: DISCUSSION_ID });
      await resolveHook().resolveDiscussion({ discussionId: DISCUSSION_ID });
    });
    expect(resolveMutate).toHaveBeenCalledTimes(2);

    const editMutate = answers('editDiscussionMessage');
    const editHook = await renderHook(useEditDiscussionMessage, editMutate);
    await act(async () => {
      await editHook().editDiscussionMessage({ messageId: MESSAGE_ID, content: 'Same' });
      await editHook().editDiscussionMessage({ messageId: MESSAGE_ID, content: 'Same' });
    });
    expect(editMutate).toHaveBeenCalledTimes(2);

    const removeMutate = answers('removeDiscussionMessage');
    const removeHook = await renderHook(useRemoveDiscussionMessage, removeMutate);
    await act(async () => {
      await removeHook().removeDiscussionMessage({ messageId: MESSAGE_ID });
      await removeHook().removeDiscussionMessage({ messageId: MESSAGE_ID });
    });
    expect(removeMutate).toHaveBeenCalledTimes(2);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });
});
