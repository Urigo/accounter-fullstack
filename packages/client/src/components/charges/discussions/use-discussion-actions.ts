import { useCallback, useMemo } from 'react';
import type { DiscussionKind } from '../../../gql/graphql.js';
import type { ReplyToDiscussionInput } from '../../../gql/schema-types.js';
import { useEditDiscussionMessage } from '../../../hooks/use-edit-discussion-message.js';
import { useRemoveDiscussionMessage } from '../../../hooks/use-remove-discussion-message.js';
import { useReopenDiscussion } from '../../../hooks/use-reopen-discussion.js';
import { useReplyToDiscussion } from '../../../hooks/use-reply-to-discussion.js';
import { useResolveDiscussion } from '../../../hooks/use-resolve-discussion.js';
import { useSetDiscussionKind } from '../../../hooks/use-set-discussion-kind.js';
import type { DiscussionActions } from './discussion-actions.js';
import { notifyDiscussionsChanged } from './discussion-changes.js';

/**
 * What a member can do to the discussions shown, wired to their mutations: replying, and the
 * actions of a discussion and its messages (resolve, reopen, change kind, edit, remove). Shared by
 * the section of a charge and the dialog of one document or transaction.
 *
 * `onChanged` is called after every change that went through: the discussions are read again by
 * whoever passes it, and so is whatever carries a count that may have moved. The header's count of
 * open issues is told as well, whoever the caller is.
 */
export function useDiscussionActions({
  businessId,
  onChanged,
}: {
  /** The business of the discussions: whose members `@` offers to mention in an edit. */
  businessId: string;
  onChanged: () => void;
}): {
  /** Adds a reply. Resolves to whether it was added. */
  reply: (input: ReplyToDiscussionInput) => Promise<boolean>;
  actions: DiscussionActions;
} {
  const { replyToDiscussion } = useReplyToDiscussion();
  const { resolveDiscussion } = useResolveDiscussion();
  const { reopenDiscussion } = useReopenDiscussion();
  const { setDiscussionKind } = useSetDiscussionKind();
  const { editDiscussionMessage } = useEditDiscussionMessage();
  const { removeDiscussionMessage } = useRemoveDiscussionMessage();

  const changed = useCallback(
    (done: unknown): boolean => {
      if (!done) {
        return false;
      }
      notifyDiscussionsChanged();
      onChanged();
      return true;
    },
    [onChanged],
  );

  const reply = useCallback(
    async (input: ReplyToDiscussionInput): Promise<boolean> =>
      changed(await replyToDiscussion({ input })),
    [replyToDiscussion, changed],
  );

  const actions = useMemo<DiscussionActions>(
    () => ({
      businessId,
      onResolve: async discussionId => changed(await resolveDiscussion({ discussionId })),
      onReopen: async discussionId => changed(await reopenDiscussion({ discussionId })),
      onSetKind: async (discussionId: string, kind: DiscussionKind) =>
        changed(await setDiscussionKind({ discussionId, kind })),
      onEditMessage: async (messageId, content) =>
        changed(await editDiscussionMessage({ messageId, content })),
      onRemoveMessage: async messageId => changed(await removeDiscussionMessage({ messageId })),
    }),
    [
      businessId,
      changed,
      resolveDiscussion,
      reopenDiscussion,
      setDiscussionKind,
      editDiscussionMessage,
      removeDiscussionMessage,
    ],
  );

  return { reply, actions };
}
