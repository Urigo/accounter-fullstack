import type { ReactElement } from 'react';
import type { ReplyToDiscussionInput } from '../../../gql/graphql.js';
import { DiscussionDraftForm } from './discussion-draft-form.js';

type Props = {
  /** The discussion the reply goes to. */
  discussionId: string;
  /** Adds the reply. Resolves to whether it was added: the text is cleared then. */
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
};

/** The reply box under a discussion (W3, W4). A reply does not reopen a resolved issue. */
export function DiscussionReplyBox({ discussionId, onReply }: Props): ReactElement {
  return (
    <DiscussionDraftForm
      label="Reply"
      placeholder="Reply…"
      submitLabel="Reply"
      dataAttribute="data-discussion-reply"
      compact
      onSubmit={content => onReply({ discussionId, content })}
    />
  );
}
